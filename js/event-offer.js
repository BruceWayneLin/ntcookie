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
  // V2 is an explicit list, including when empty. Never infer slides after migration.
  const originalImage = 'assets/v2/03-homepage/home-hero.webp';
  const eventLink = id => 'shop.html?event=' + encodeURIComponent(id);
  const eventImage = ev => ev?.design?.posters?.[0]?.image || ev?.poster || Object.values(ev?.banners || {})[0] || '';
  function migrateHome(settings, day) {
    const old = settings.homeSlides || {};
    if (old.version === 2 && Array.isArray(old.slides)) return old;
    const events = settings.events || (settings.event ? [{ ...settings.event, enabled: true }] : []);
    const owners = (Array.isArray(old.slides) ? old.slides : []).map(row => {
      const normalized = { alt: '', link: '', enabled: true, start: '', end: '', ...row, type: 'image', linkType: row.linkType || (row.link ? 'custom' : 'none') };
      // Old public catalogs omit the other events; leave existing links alone there.
      if (settings.events && normalized.linkType === 'event' && !events.some(ev => normalized.link === eventLink(ev.id))) {
        normalized.linkType = normalized.link ? 'custom' : 'none';
      }
      return normalized;
    });
    const ids = new Set(owners.map(row => row.id));
    const unique = base => { let id = base, n = 1; while (ids.has(id)) id = base + '-' + n++; ids.add(id); return id; };
    const siteHero = settings.site?.['home.hero'];
    const original = [{
      id: unique('legacy-original'), type: 'image', image: (typeof siteHero === 'string' ? siteHero : siteHero?.v) || originalImage,
      alt: '原本首頁圖片', enabled: old.showOriginal !== false, linkType: 'none', link: '', start: '', end: '',
    }];
    // Keep existing owner banners and the currently active event first. Future
    // events fill remaining capacity in the old event priority order.
    const eligible = events.filter(ev => ev.enabled && ev.start && ev.end && ev.end >= day);
    const active = eligible.find(ev => ev.start <= day);
    const ordered = [...(active ? [active] : []), ...eligible.filter(ev => ev !== active)];
    // A blank event-row image is an explicit binding to the event's poster/banner;
    // an uploaded nonempty image overrides the event artwork.
    const eventRows = ordered.slice(0, Math.max(0, 10 - owners.length - original.length)).map(ev => ({
      id: unique('legacy-event-' + ev.id), type: 'event', eventId: ev.id, image: '', alt: '',
      enabled: true, linkType: 'event', link: eventLink(ev.id), start: '', end: '',
    }));
    return { version: 2, slides: [...eventRows, ...owners, ...original] };
  }
  return { offerOf, describe, migrateHome, originalImage, eventLink, eventImage };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NTCEventOffer;
