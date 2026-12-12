#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Shopee Media & Product Extractor for Muse Studio Mac
Extracts high-resolution product images, video, title, price, description, and technical specs (attributes) from any Shopee link.
Uses curl_cffi with Chrome impersonation to bypass Cloudflare/Akamai anti-bot WAF.
"""

import sys
import os
import re
import json
import base64
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs, unquote, urlparse

SHORT_DOMAINS = ("s.shopee.vn", "shope.ee", "vn.shp.ee", "shp.ee")
RESERVED_SHOP_PATHS = {
    "mall", "flash_sale", "search", "cart", "user", "buyer", "m",
    "collections", "daily_discover", "api", "product", "shop",
    "universal-link", "verify", "error_page", "checkout", "categories",
    "supermarket", "live", "video", "voucher-wallet", "campaigns",
    "static", "terms", "privacy", "about", "a", "b", "c", "g",
}

def clean_filename(name):
    cleaned = re.sub(r'[\\/*?:"<>|]', "", name).strip()
    return cleaned[:60] if cleaned else "shopee_product"

def _is_short_domain(url_str):
    host = (urlparse(url_str).hostname or "").lower()
    return any(host == d or host.endswith(f".{d}") for d in SHORT_DOMAINS)

def _extract_embedded_target(url_str, depth=0):
    """Inspect a Shopee URL (and its origin_link/redir query params) for shopId/itemId or shop username."""
    u = (url_str or "").strip()
    if not u:
        return None
    if not u.startswith(("http://", "https://")) and any(
        u.lower().startswith(prefix)
        for prefix in ("shopee.vn/", "www.shopee.vn/", "s.shopee.vn/", "vn.shp.ee/", "shp.ee/", "shope.ee/")
    ):
        u = "https://" + u
    parsed = urlparse(u)
    if depth < 2 and parsed.query:
        qs = parse_qs(parsed.query)
        for key in ("origin_link", "redir", "url", "target_url"):
            vals = qs.get(key)
            if vals:
                inner = unquote(vals[0]).strip()
                res = _extract_embedded_target(inner, depth + 1)
                if res and res.get("kind") != "shortlink":
                    return res

    path = parsed.path or ""
    m_pair = re.search(r'/(\d{5,15})/(\d{5,15})', path) or re.search(r'i\.(\d{5,15})\.(\d{5,15})', path)
    if m_pair:
        sid, iid = int(m_pair.group(1)), int(m_pair.group(2))
        return {
            "kind": "product",
            "shopId": sid,
            "itemId": iid,
            "canonicalUrl": f"https://shopee.vn/product/{sid}/{iid}",
        }

    m_shop = re.search(r'/shop/(\d{4,15})(?:/|$)', path)
    if m_shop:
        sid = int(m_shop.group(1))
        return {
            "kind": "shop",
            "shopId": sid,
            "itemId": None,
            "canonicalUrl": f"https://shopee.vn/shop/{sid}",
        }

    host = (parsed.hostname or "").lower()
    if _is_short_domain(u) or "universal-link" in path.lower():
        return {"kind": "shortlink", "canonicalUrl": u}

    if "shopee." in host:
        segs = [s.strip() for s in path.split("/") if s.strip()]
        if segs:
            uname = segs[0].lstrip("@")
            if (
                len(uname) >= 2
                and re.match(r'^[A-Za-z0-9._-]+$', uname)
                and uname.lower() not in RESERVED_SHOP_PATHS
            ):
                return {
                    "kind": "shop_username",
                    "username": uname,
                    "canonicalUrl": f"https://shopee.vn/{uname}",
                }
    return None

def _resolve_username_to_shop(username, session):
    """Best-effort lookup of numeric shopId from Shopee username via API v4 then storefront HTML."""
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
        "Referer": f"https://shopee.vn/{username}",
        "X-Requested-With": "XMLHttpRequest",
        "X-API-Source": "pc",
        "X-Shopee-Language": "vi",
    }
    waf_blocked = False
    for endpoint in (
        f"https://shopee.vn/api/v4/shop/get_shop_base?username={username}",
        f"https://shopee.vn/api/v4/shop/get_shop_detail?username={username}",
    ):
        try:
            r = session.get(endpoint, headers=headers, timeout=10)
            if r.status_code == 403:
                waf_blocked = True
                continue
            if r.status_code == 200:
                payload = r.json()
                data = payload.get("data") or {}
                sid = data.get("shopid") or data.get("shop_id")
                if sid:
                    return {
                        "shopId": int(sid),
                        "shopName": (data.get("name") or "").strip(),
                        "wafBlocked": False,
                    }
                if payload.get("error") in (90309999, 403):
                    waf_blocked = True
        except Exception as e:
            sys.stderr.write(f"Shop username API error ({endpoint}): {e}\n")

    try:
        html_headers = {
            "User-Agent": headers["User-Agent"],
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
            "Referer": "https://shopee.vn/",
        }
        r = session.get(f"https://shopee.vn/{username}", headers=html_headers, allow_redirects=True, timeout=12)
        if r.status_code == 403:
            waf_blocked = True
        elif r.status_code == 200 and r.text:
            if "verify" in (r.url or "").lower() or "error_page" in (r.url or "").lower():
                waf_blocked = True
            m_sid = re.search(r'"shop(?:id|Id)"\s*:\s*(\d{4,15})', r.text)
            if m_sid:
                m_name = re.search(r'"(?:shop_name|shopName|name)"\s*:\s*"([^"]{2,80})"', r.text)
                return {
                    "shopId": int(m_sid.group(1)),
                    "shopName": m_name.group(1) if m_name else "",
                    "wafBlocked": False,
                }
            title_m = re.search(r'<title[^>]*>(.*?)</title>', r.text, re.S)
            if title_m and "captcha" in title_m.group(1).lower():
                waf_blocked = True
    except Exception as e:
        sys.stderr.write(f"Shop HTML lookup error: {e}\n")

    return {"shopId": None, "shopName": "", "wafBlocked": waf_blocked}

def resolve_shopee_target(url):
    """Resolve shortlinks (vn.shp.ee, s.shopee.vn, shp.ee, shope.ee) and shop URLs."""
    final_url = url.strip()
    immediate = _extract_embedded_target(final_url)
    if immediate and immediate.get("kind") in ("product", "shop"):
        return {
            "ok": True,
            "kind": immediate["kind"],
            "resolvedUrl": immediate["canonicalUrl"],
            "shopId": immediate["shopId"],
            "itemId": immediate.get("itemId"),
            "username": "",
            "shopName": "",
            "wafBlocked": False,
        }

    needs_network = bool(
        (immediate and immediate.get("kind") in ("shortlink", "shop_username"))
        or _is_short_domain(final_url)
        or "universal-link" in final_url.lower()
    )
    if not needs_network:
        return {
            "ok": True,
            "kind": "unknown",
            "resolvedUrl": final_url,
            "shopId": None,
            "itemId": None,
            "username": "",
            "shopName": "",
            "wafBlocked": False,
        }

    try:
        from curl_cffi import requests as curl_requests
        s = curl_requests.Session(impersonate="chrome")
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
        }

        cur = final_url
        best_username = immediate.get("username") if immediate and immediate.get("kind") == "shop_username" else None
        for _ in range(8):
            target_now = _extract_embedded_target(cur)
            if target_now and target_now.get("kind") in ("product", "shop"):
                return {
                    "ok": True,
                    "kind": target_now["kind"],
                    "resolvedUrl": target_now["canonicalUrl"],
                    "shopId": target_now["shopId"],
                    "itemId": target_now.get("itemId"),
                    "username": best_username or "",
                    "shopName": "",
                    "wafBlocked": False,
                }
            if target_now and target_now.get("kind") == "shop_username":
                best_username = target_now["username"]
                break

            resp = s.get(cur, headers=headers, allow_redirects=False, timeout=10)
            if resp.status_code in (301, 302, 303, 307, 308) and "location" in resp.headers:
                loc = resp.headers["location"].strip()
                if loc.startswith("/"):
                    base = urlparse(cur)
                    loc = f"{base.scheme}://{base.netloc}{loc}"
                hop_target = _extract_embedded_target(loc)
                if hop_target and hop_target.get("kind") in ("product", "shop"):
                    return {
                        "ok": True,
                        "kind": hop_target["kind"],
                        "resolvedUrl": hop_target["canonicalUrl"],
                        "shopId": hop_target["shopId"],
                        "itemId": hop_target.get("itemId"),
                        "username": best_username or "",
                        "shopName": "",
                        "wafBlocked": False,
                    }
                if "error_page" in loc.lower() or "/buyer/login" in loc.lower():
                    break
                cur = loc
                continue

            if resp.text:
                m_meta = re.search(r'<meta[^>]+http-equiv=["\']refresh["\'][^>]+url=([^"\'>\s]+)', resp.text, re.I)
                m_win = re.search(r'window\.location(?:\.href|\.replace)?\s*(?:=|\()\s*["\']([^"\']+)["\']', resp.text)
                m_deep = re.search(r'"origin_link"\s*:\s*"([^"]+)"', resp.text)
                next_url = None
                for m in (m_meta, m_win, m_deep):
                    if m:
                        next_url = m.group(1).replace("&amp;", "&").replace("\\u002F", "/").replace("\\/", "/")
                        break
                if next_url:
                    next_target = _extract_embedded_target(next_url)
                    if next_target and next_target.get("kind") in ("product", "shop"):
                        return {
                            "ok": True,
                            "kind": next_target["kind"],
                            "resolvedUrl": next_target["canonicalUrl"],
                            "shopId": next_target["shopId"],
                            "itemId": next_target.get("itemId"),
                            "username": best_username or "",
                            "shopName": "",
                            "wafBlocked": False,
                        }
                    if next_url != cur:
                        cur = next_url
                        continue
            final_url = resp.url or cur
            break

        if best_username:
            shop_info = _resolve_username_to_shop(best_username, s)
            if shop_info.get("shopId"):
                sid = shop_info["shopId"]
                return {
                    "ok": True,
                    "kind": "shop",
                    "resolvedUrl": f"https://shopee.vn/shop/{sid}",
                    "shopId": sid,
                    "itemId": None,
                    "username": best_username,
                    "shopName": shop_info.get("shopName", ""),
                    "wafBlocked": False,
                }
            return {
                "ok": True,
                "kind": "shop_username",
                "resolvedUrl": f"https://shopee.vn/{best_username}",
                "shopId": None,
                "itemId": None,
                "username": best_username,
                "shopName": "",
                "wafBlocked": bool(shop_info.get("wafBlocked")),
            }

        return {
            "ok": True,
            "kind": "unknown",
            "resolvedUrl": cur or final_url,
            "shopId": None,
            "itemId": None,
            "username": "",
            "shopName": "",
            "wafBlocked": False,
        }
    except Exception as e:
        sys.stderr.write(f"Shortlink resolve error: {e}\n")
        return {
            "ok": True,
            "kind": "shop_username" if (immediate and immediate.get("kind") == "shop_username") else "unknown",
            "resolvedUrl": final_url,
            "shopId": None,
            "itemId": None,
            "username": (immediate.get("username") if immediate else "") or "",
            "shopName": "",
            "wafBlocked": True,
        }

def resolve_shopee_url(url):
    """Resolve shortlinks (vn.shp.ee, s.shopee.vn, shope.ee) to full product URL using curl_cffi."""
    info = resolve_shopee_target(url)
    return info.get("resolvedUrl") or url.strip()

def extract_product_data_from_json(data):
    """Extract product images, video, title, description, price, and specs (attributes) from Shopee SSR initialState."""
    main_images = []
    video_url = None
    title = None
    description = ""
    attributes = []
    price_str = ""

    if not isinstance(data, dict):
        return main_images, video_url, title, description, attributes, price_str

    init = data.get("initialState", {})

    # Method 1: Look in DOMAIN_PDP.data.PDP_BFF_DATA.cachedMap
    pdp_data = init.get("DOMAIN_PDP", {}).get("data", {}).get("PDP_BFF_DATA", {})
    cached = pdp_data.get("cachedMap", {})
    if not cached:
        cached = init.get("cachedMap", {})

    if isinstance(cached, dict) and cached:
        for key, p_data in cached.items():
            if not isinstance(p_data, dict):
                continue
            item = p_data.get("item", {})
            if not title:
                title = item.get("title") or item.get("name")
            if not description:
                description = item.get("description", "")
            if not attributes and item.get("attributes"):
                for a in item.get("attributes"):
                    if isinstance(a, dict) and a.get("name") and a.get("value"):
                        attributes.append({
                            "name": str(a.get("name")).strip(),
                            "value": str(a.get("value")).strip()
                        })
            if not main_images:
                imgs = p_data.get("product_images", {}).get("images") or item.get("images") or []
                if isinstance(imgs, list):
                    main_images = [img for img in imgs if isinstance(img, str) and img]
            if not video_url:
                vid = p_data.get("product_images", {}).get("video") or {}
                if isinstance(vid, dict) and vid.get("url"):
                    video_url = vid.get("url")
            # Calculate price
            raw_price = item.get("price") or item.get("price_min") or 0
            if raw_price:
                price_str = f"{int(raw_price / 100000):,} đ".replace(",", ".")
            break

    # Method 2: Fallback to item.items in initialState
    if not title or not main_images:
        items_dict = init.get("item", {}).get("items", {})
        if isinstance(items_dict, dict):
            for k, it in items_dict.items():
                if isinstance(it, dict):
                    if not title:
                        title = it.get("title") or it.get("name")
                    if not description:
                        description = it.get("description", "")
                    if not attributes and it.get("attributes"):
                        for a in it.get("attributes"):
                            if isinstance(a, dict) and a.get("name") and a.get("value"):
                                attributes.append({
                                    "name": str(a.get("name")).strip(),
                                    "value": str(a.get("value")).strip()
                                })
                    if not main_images and it.get("images"):
                        main_images = [img for img in it.get("images") if isinstance(img, str) and img]
                    raw_price = it.get("price") or it.get("price_min") or 0
                    if raw_price and not price_str:
                        price_str = f"{int(raw_price / 100000):,} đ".replace(",", ".")

    # Method 3: Deep search tree if still missing
    if not main_images or not title or not description:
        def search_tree(obj):
            nonlocal main_images, video_url, title, description, attributes
            if not obj:
                return
            if isinstance(obj, dict):
                if not main_images and "product_images" in obj and isinstance(obj["product_images"], dict):
                    imgs = obj["product_images"].get("images")
                    if imgs and isinstance(imgs, list):
                        main_images = [img for img in imgs if isinstance(img, str) and img]
                    vid = obj["product_images"].get("video")
                    if vid and isinstance(vid, dict) and not video_url:
                        video_url = vid.get("url")

                if not main_images and "gallery_contents" in obj and isinstance(obj["gallery_contents"], list):
                    imgs = []
                    for g in obj["gallery_contents"]:
                        if isinstance(g, dict):
                            u = g.get("image", {}).get("url")
                            if u and isinstance(u, str):
                                imgs.append(u)
                    if imgs:
                        main_images = imgs

                if not title and "title" in obj and isinstance(obj["title"], str) and len(obj["title"]) > 5:
                    title = obj["title"]

                if not description and "description" in obj and isinstance(obj["description"], str) and len(obj["description"]) > 20:
                    description = obj["description"]

                for k, v in obj.items():
                    if main_images and title and description:
                        break
                    search_tree(v)
            elif isinstance(obj, list):
                for item in obj:
                    if main_images and title and description:
                        break
                    search_tree(item)

        search_tree(data)

    return main_images, video_url, title, description, attributes, price_str

def download_and_encode_image(url_and_index, save_dir=None):
    idx, img_url = url_and_index
    try:
        from curl_cffi import requests as curl_requests
        s = curl_requests.Session(impersonate="chrome")
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Referer": "https://shopee.vn/"
        }
        r = s.get(img_url, headers=headers, timeout=15)
        if r.status_code == 200 and r.content:
            data = r.content
            b64_str = base64.b64encode(data).decode("utf-8")
            mime = "image/jpeg"
            if data[:4] == b"\x89PNG":
                mime = "image/png"
            elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
                mime = "image/webp"

            fname = f"shopee_anh_{idx:02d}.jpg"
            if save_dir:
                try:
                    fpath = os.path.join(save_dir, fname)
                    with open(fpath, "wb") as f:
                        f.write(data)
                except Exception:
                    pass

            return {
                "name": fname,
                "filename": fname,
                "url": img_url,
                "size": len(data),
                "mime": mime,
                "dataUrl": f"data:{mime};base64,{b64_str}",
                "b64": b64_str,
                "role": "product"
            }
    except Exception as e:
        sys.stderr.write(f"Error downloading {img_url}: {e}\n")
    return None

def main():
    args = [a for a in sys.argv[1:] if a != "--resolve-only"]
    resolve_only = "--resolve-only" in sys.argv[1:]
    if not args:
        print(json.dumps({"ok": False, "error": "Vui lòng cung cấp link Shopee"}))
        sys.exit(1)

    raw_url = args[0].strip()
    if not raw_url:
        print(json.dumps({"ok": False, "error": "Link Shopee trống"}))
        sys.exit(1)

    if resolve_only:
        print(json.dumps(resolve_shopee_target(raw_url), ensure_ascii=False))
        return

    final_url = resolve_shopee_url(raw_url)

    # 1. Fetch HTML using curl_cffi with chrome impersonation
    html_text = ""
    try:
        from curl_cffi import requests as curl_requests
        s = curl_requests.Session(impersonate="chrome")
        headers = {
            "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "accept-language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
            "referer": "https://shopee.vn/",
            "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "x-api-source": "pc",
            "x-shopee-language": "vi",
        }
        res = s.get(final_url, headers=headers, timeout=20)
        if res.status_code == 200:
            html_text = res.text
    except Exception as e:
        sys.stderr.write(f"curl_cffi failed: {e}\n")

    if not html_text:
        print(json.dumps({"ok": False, "error": "Shopee không phản hồi mã nguồn trang hoặc bị chặn bot"}))
        sys.exit(1)

    # 2. Extract JSON from <script type="text/mfe-initial-data">
    main_images = []
    video_url = None
    prod_title = ""
    description = ""
    attributes = []
    price_str = ""

    m = re.search(r'<script type="text/mfe-initial-data"[^>]*>(.*?)</script>', html_text, re.S)
    if m:
        try:
            data = json.loads(m.group(1))
            main_images, video_url, prod_title, description, attributes, price_str = extract_product_data_from_json(data)
        except Exception as e:
            sys.stderr.write(f"JSON parse error: {e}\n")

    # Fallback to regex if JSON extraction missed images or title
    if not main_images:
        hashes = list(dict.fromkeys(re.findall(r'down-vn\.img\.susercontent\.com/file/([a-zA-Z0-9_-]+)', html_text)))
        if hashes:
            main_images = hashes[:12]

    if not prod_title:
        title_m = re.search(r'<title[^>]*>(.*?)</title>', html_text, re.S)
        if title_m:
            raw_title = title_m.group(1)
            prod_title = re.sub(r'\s*\|\s*Shopee\s*(?:Việt Nam|Vietnam)?.*', '', raw_title, flags=re.I).strip()

    if not main_images:
        print(json.dumps({"ok": False, "error": "Không tìm thấy album ảnh chính của sản phẩm Shopee này"}))
        sys.exit(1)

    # 3. Format full CDN URLs (remove @resize and _tn to get original 100% full-res images)
    full_image_urls = []
    for img in main_images:
        if isinstance(img, str) and img:
            if img.startswith("http"):
                clean_url = img.split("@")[0].split("?")[0]
                full_image_urls.append(clean_url)
            else:
                clean_hash = img.split("@")[0].split("?")[0]
                full_image_urls.append(f"https://down-vn.img.susercontent.com/file/{clean_hash}")

    # Remove duplicates while preserving original gallery order
    dedup_urls = list(dict.fromkeys(full_image_urls))

    # 4. Save to ~/Downloads/Shopee_[title]
    clean_title = clean_filename(prod_title or "Shopee_Product")
    save_dir = os.path.expanduser(f"~/Downloads/Shopee_{clean_title}")
    try:
        os.makedirs(save_dir, exist_ok=True)
    except Exception:
        save_dir = None

    # 5. Download images concurrently
    tasks = [(idx, url) for idx, url in enumerate(dedup_urls, start=1)]
    encoded_images = []
    with ThreadPoolExecutor(max_workers=6) as executor:
        results = list(executor.map(lambda t: download_and_encode_image(t, save_dir), tasks))
        for res in results:
            if res:
                encoded_images.append(res)

    # 6. Format technical specs text for prompt injection
    specs_lines = []
    for attr in attributes:
        name = attr.get("name")
        val = attr.get("value")
        if name and val:
            specs_lines.append(f"{name}: {val}")
    specs_text = "\n".join(specs_lines)

    # 7. Construct final structured output
    output = {
        "ok": True,
        "title": prod_title,
        "clean_title": clean_title,
        "price": price_str,
        "total_images": len(dedup_urls),
        "images": dedup_urls,               # Clean string CDN URLs for instant <img src> rendering
        "image_details": encoded_images,    # Objects with base64 dataUrl and file details
        "video": {"url": video_url, "name": "video_san_pham.mp4"} if video_url else None,
        "description": description.strip() if description else "",
        "attributes": attributes,           # Array of { name, value }
        "specs_text": specs_text,           # Formatted specs string
        "save_dir": save_dir
    }

    print(json.dumps(output, ensure_ascii=False))

if __name__ == "__main__":
    main()
