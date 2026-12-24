"""JSON-LD страницы в едином виде — и для Product + AggregateOffer, и для ProductGroup с Product и Offer на каждый размер.

product(ld) возвращает поля первой карточки (name, description, kind…) и offers в одном формате:
lowPrice, highPrice, offerCount, availability, availabilityStarts, by_size — список вариантов
(size, price, availability, availabilityStarts, gtin, sku, url). errors — чего не хватает в разметке.
"""
import json


def is_type(x, t):
    v = x.get("@type") if isinstance(x, dict) else None
    return t == v or (isinstance(v, list) and t in v)


def as_list(x):
    return x if isinstance(x, list) else [] if x is None else [x]


def flatten(scripts):
    """Все объекты верхнего уровня: отдельные блоки, массивы и @graph"""
    out = []
    for s in scripts:
        try:
            j = json.loads(s)
        except Exception:
            out.append({"@type": "BAD"})
            continue
        for x in as_list(j):
            out += as_list(x["@graph"]) if isinstance(x, dict) and "@graph" in x else [x]
    return [x for x in out if isinstance(x, dict)]


short = lambda a: str(a or "").split("/")[-1]
GTIN = ("gtin", "gtin8", "gtin12", "gtin13", "gtin14")
gtin = lambda x: next((x[k] for k in GTIN if x.get(k)), None)


def variant(p, o):
    return {"size": p.get("size") if not isinstance(p.get("size"), dict) else p["size"].get("name"), "price": o.get("price", o.get("lowPrice")),
            "availability": short(o.get("availability")), "availabilityStarts": o.get("availabilityStarts"),
            "gtin": gtin(p) or gtin(o), "sku": p.get("sku") or o.get("sku"), "url": o.get("url") or p.get("url")}


def product(ld):
    group = next((x for x in ld if is_type(x, "ProductGroup")), None)
    products = [x for x in ld if is_type(x, "Product") and not is_type(x, "ProductGroup")]
    if not group and not products:
        return None
    errors = []
    if group:
        by_id = {x["@id"]: x for x in products if x.get("@id")}
        gid = group.get("@id")
        vs = [by_id.get(v.get("@id"), v) for v in as_list(group.get("hasVariant"))]
        # Второй разрешённый вид: варианты отдельно, со ссылкой isVariantOf на группу
        vs += [p for p in products if p not in vs and gid and any(r.get("@id") == gid for r in as_list(p.get("isVariantOf")) if isinstance(r, dict))]
        base, kind = group, "ProductGroup"
        for k in ("name", "productGroupID", "variesBy"):
            if not group.get(k): errors.append(f"нет {k}")
        if not vs: errors.append("нет вариантов")
        rows = []
        for v in vs:
            os_ = [o for o in as_list(v.get("offers")) if isinstance(o, dict)]
            if not os_: errors.append("вариант без offers")
            if not v.get("size"): errors.append("вариант без size")
            rows += [variant(v, o) for o in os_]
        seen = [r["url"] for r in rows if r["url"]]
        if len(seen) != len(set(seen)): errors.append("одинаковые url у вариантов")
        skus = [r["sku"] for r in rows if r["sku"]]
        if len(skus) != len(set(skus)): errors.append("одинаковые sku у вариантов")
    else:
        base, kind = products[0], "Product"
        rows = [variant(base, o) for o in as_list(base.get("offers")) if isinstance(o, dict) and not is_type(o, "AggregateOffer")]
    agg = next((o for o in as_list(base.get("offers")) if is_type(o, "AggregateOffer")), None)
    for r in rows:
        if r["price"] in (None, "", 0): errors.append("вариант без цены")
        if not r["availability"]: errors.append("вариант без наличия")
    if agg:
        offers = {**{k: agg.get(k) for k in ("lowPrice", "highPrice", "offerCount", "availabilityStarts")}, "availability": short(agg.get("availability"))}
        shipping = bool(agg.get("shippingDetails"))
    else:
        if not rows: errors.append("нет предложений")
        prices = [float(r["price"]) for r in rows if r["price"] not in (None, "")]
        av = [r["availability"] for r in rows]
        offers = {"lowPrice": min(prices, default=None), "highPrice": max(prices, default=None), "offerCount": len(rows),
                  "availability": next((a for a in ("InStock", "PreOrder", "OutOfStock") if a in av), ""),
                  "availabilityStarts": next((r["availabilityStarts"] for r in rows if r["availabilityStarts"]), None)}
        all_offers = [o for v in (vs if group else [base]) for o in as_list(v.get("offers")) if isinstance(o, dict)]
        shipping = bool(all_offers) and all(o.get("shippingDetails") for o in all_offers)
    offers["by_size"] = rows
    img = as_list(base.get("image"))
    cat = base.get("category")
    return {"kind": kind, "name": base.get("name"), "description": base.get("description"), "image": img, "category": cat, "brand": base.get("brand"),
            "color": base.get("color"), "gtin": bool(gtin(base) or any(r["gtin"] for r in rows)), "mpn": base.get("mpn"),
            "reviews": "aggregateRating" in base, "shipping": shipping, "offers": offers, "errors": sorted(set(errors))}


if __name__ == "__main__":
    # Самопроверка: python3 ld.py
    o = lambda s, a, **k: {"@type": "Product", "size": s, "sku": s, "offers": {"@type": "Offer", "price": 100, "availability": "https://schema.org/" + a, "url": "/p?size=" + s, "shippingDetails": {}, **k}}
    old = product(flatten([json.dumps({"@type": "Product", "name": "A", "offers": {"@type": "AggregateOffer", "lowPrice": 1, "highPrice": 2, "offerCount": 3, "availability": "https://schema.org/InStock"}})]))
    assert old["kind"] == "Product" and old["offers"]["offerCount"] == 3 and old["offers"]["availability"] == "InStock" and not old["errors"]
    g = {"@type": "ProductGroup", "@id": "#g", "name": "A", "productGroupID": "1", "variesBy": "https://schema.org/size"}
    nested = product(flatten([json.dumps({"@graph": [{**g, "hasVariant": [o("S", "OutOfStock"), o("M", "PreOrder", availabilityStarts="2027-01-20")]}]})]))
    assert nested["kind"] == "ProductGroup" and nested["offers"]["availability"] == "PreOrder" and nested["offers"]["availabilityStarts"] == "2027-01-20" and not nested["errors"], nested
    refs = product(flatten([json.dumps([g, {**o("S", "InStock"), "isVariantOf": {"@id": "#g"}}, {**o("M", "InStock"), "isVariantOf": {"@id": "#g"}}])]))
    assert refs["offers"]["offerCount"] == 2 and not refs["errors"], refs
    byid = product(flatten([json.dumps([{**g, "hasVariant": [{"@id": "#s"}]}, {**o("S", "InStock"), "@id": "#s"}])]))
    assert byid["offers"]["offerCount"] == 1 and not byid["errors"], byid
    broken = product(flatten([json.dumps({**g, "hasVariant": [{"@type": "Product", "size": "S"}, o("M", "InStock"), o("M", "InStock")]})]))
    assert {"вариант без offers", "одинаковые sku у вариантов", "одинаковые url у вариантов"} <= set(broken["errors"]), broken
    assert product(flatten(["{плохой json"])) is None
    print("ld.py: всё верно")
