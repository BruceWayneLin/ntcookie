// The home hero and the server-rendered LINE card describe the same public offer.
const NTCEventOffer = (() => {
  // Use the effective catalog prices. This includes the assorted canelé box.
  function offerOf(settings, products, ev = settings.event) {
    const visible = products.filter(p => p.active !== false && p.category !== 'topup');
    const offers = visible.filter(p => p.listPrice != null && p.price < p.listPrice);
    const canele = settings.canele;
    if (canele?.assortedListPrice != null && canele.assortedPrice < canele.assortedListPrice) {
      offers.push({ category: 'canele', price: canele.assortedPrice, listPrice: canele.assortedListPrice });
    }
    // Free-shipping-only events have no listPrice. Match the same scoped
    // frozen boxes that count towards the server's event shipping threshold.
    const targets = !offers.length && ev?.freeShipQty && ev.scope === 'some'
      ? visible.filter(p => (p.category === 'canele' ||
          (p.unit === '盒' && settings.categories?.some(c => c.id === p.category && c.temp === 'frozen'))) &&
        (ev.cats?.includes(p.category) || ev.productIds?.includes(p.id) || ev.prices?.[p.id]))
      : offers;
    const categories = new Set(targets.map(p => p.category));
    let href = 'shop.html';
    if (categories.size === 1) {
      const { category } = targets[0];
      if (category === 'cookie') {
        const series = new Set(targets.map(p => p.series));
        const commonGroup = settings.cookie?.groups?.find(g => [...series].every(id =>
          settings.cookie.series?.some(s => s.id === id && s.groups?.includes(g.id))));
        href = series.size === 1 && targets[0].series ? 'cookies.html?s=' + encodeURIComponent(targets[0].series)
          : commonGroup ? 'cookies.html?g=' + encodeURIComponent(commonGroup.id) : 'cookies.html';
      } else if (category === 'meringue') href = targets.every(p => p.unit === '包') ? 'meringue-bags.html' : 'meringue.html';
      else if (category === 'canele') href = 'canele.html';
      else href = 'category.html?c=' + encodeURIComponent(category);
    }
    return { href, hasOffers: offers.length > 0, product: offers.length === 1 ? offers[0] : null };
  }
  // Older events put the product name and both prices in a single note.
  function bannerTitle(ev, poster) {
    if (!poster) return ev.name;
    const priceStart = /(?:原價|定價|售價|優惠價|活動價|特價)(?=\s*[:：]?\s*(?:NT|[$＄]|\d))|(?:NTD?|(?:NT\s*)?[$＄])\s*\d|\d[\d,]*\s*(?:元|→)/iu;
    const namePart = value => (value || '').split(priceStart, 1)[0]
      .replace(/[\s・·｜|，,：:（(／/–—-]+$/u, '').trim();
    const noteTitle = namePart(ev.note).split(/[\n｜|，。；;／]|,(?!\d)/u, 1)[0].trim();
    return namePart(poster.title) || noteTitle || ev.name;
  }
  function describe(ev, settings, products) {
    const { href, product, hasOffers } = offerOf(settings, products, ev);
    const poster = ev.design?.posters?.[0] || (ev.poster ? { image: ev.poster } : null);
    // A poster-only event has no discounted SKU from which to infer a product page.
    const productPage = /^(?:category|canele|meringue(?:-bags)?|cookies|shop|custom)\.html(?:\?[a-z0-9=&_-]{0,80})?$/i;
    const target = !hasOffers && productPage.test(poster?.link) ? poster.link : href;
    const banners = ev.banners || {};
    const category = product?.category;
    const banner = banners['c-' + category] || banners['page-' + category] || banners[category] || Object.values(banners)[0];
    return {
      href: target, title: bannerTitle(ev, poster), image: poster?.image || banner || '',
      titleField: poster ? 'title' : 'name',
      listPrice: product?.listPrice, price: product?.price,
    };
  }
  return { offerOf, describe };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NTCEventOffer;
