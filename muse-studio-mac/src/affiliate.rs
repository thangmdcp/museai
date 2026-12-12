use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub const SHOPEE_AFFILIATE_ENDPOINT: &str = "https://open-api.affiliate.shopee.vn/graphql";

const FULL_NODE_FIELDS: &str = "itemId productName commissionRate sellerCommissionRate shopeeCommissionRate commission sales price priceMin priceMax priceDiscountRate ratingStar shopId shopName shopType productCatIds productLink offerLink imageUrl periodStartTime periodEndTime";
const CORE_NODE_FIELDS: &str = "itemId productName commissionRate commission sales priceMin priceMax productLink offerLink imageUrl shopId shopName productCatIds ratingStar";
const MINIMAL_NODE_FIELDS: &str = "itemId productName commissionRate commission priceMin priceMax productLink offerLink imageUrl shopId shopName";
const LEGACY_NODE_FIELDS: &str = "productId productName commissionRate commission price productLink offerLink imageUrl shopId shopName";

const FULL_SHOP_FIELDS: &str = "shopId shopName commissionRate ratingStar shopType imageUrl originalLink offerLink remainingBudget sellerCommCoveRatio periodStartTime periodEndTime";
const CORE_SHOP_FIELDS: &str = "shopId shopName commissionRate ratingStar shopType imageUrl originalLink offerLink";

const SHORT_LINK_HOSTS: &[&str] = &["s.shopee.vn", "vn.shp.ee", "shp.ee", "shope.ee"];
const RESERVED_SHOPEE_PATHS: &[&str] = &[
    "mall",
    "flash_sale",
    "search",
    "cart",
    "user",
    "buyer",
    "m",
    "collections",
    "daily_discover",
    "api",
    "product",
    "shop",
    "universal-link",
    "verify",
    "error_page",
    "checkout",
    "categories",
    "supermarket",
    "live",
    "video",
    "voucher-wallet",
    "campaigns",
    "static",
    "terms",
    "privacy",
    "about",
    "a",
    "b",
    "c",
    "g",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProductQueryMode {
    DirectIds,
    MatchIdListType,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ParsedShopeeInput {
    Product {
        shop_id: i64,
        item_id: i64,
        canonical_url: String,
    },
    ShopId {
        shop_id: i64,
        canonical_url: String,
    },
    ShopUsername {
        username: String,
        canonical_url: String,
    },
    ShortLink {
        url: String,
    },
    Keyword {
        text: String,
    },
}

#[derive(Clone, Debug, Default)]
pub struct SearchParams {
    pub keyword: String,
    pub sort_type: Option<i64>,
    pub list_type: Option<i64>,
    pub product_cat_id: Option<i64>,
    pub match_id: Option<i64>,
    pub shop_id: Option<i64>,
    pub item_id: Option<i64>,
    pub is_ams_offer: bool,
    pub is_key_seller: bool,
    pub page: i64,
    pub limit: i64,
    pub scroll_id: String,
}

impl SearchParams {
    pub fn from_json(v: &Value) -> Self {
        let keyword = v["keyword"].as_str().unwrap_or("").trim().to_string();
        let sort_type = v["sortType"].as_i64().filter(|n| (1..=5).contains(n));
        let list_type = v["listType"].as_i64().filter(|n| (0..=5).contains(n));
        let product_cat_id = v["productCatId"].as_i64().filter(|&n| n > 0);
        let match_id = v["matchId"].as_i64().filter(|&n| n > 0);
        let shop_id = v["shopId"].as_i64().filter(|&n| n > 0);
        let item_id = v["itemId"].as_i64().filter(|&n| n > 0);
        let is_ams_offer = v["isAMSOffer"] == true;
        let is_key_seller = v["isKeySeller"] == true;
        let page = v["page"].as_i64().unwrap_or(1).max(1);
        let limit = v["limit"].as_i64().unwrap_or(24).clamp(1, 50);
        let scroll_id = v["scrollId"].as_str().unwrap_or("").trim().to_string();
        Self {
            keyword,
            sort_type,
            list_type,
            product_cat_id,
            match_id,
            shop_id,
            item_id,
            is_ams_offer,
            is_key_seller,
            page,
            limit,
            scroll_id,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct ShopSearchParams {
    pub keyword: String,
    pub shop_id: Option<i64>,
    pub shop_type: Vec<i64>,
    pub is_key_seller: bool,
    pub sort_type: Option<i64>,
    pub page: i64,
    pub limit: i64,
    pub scroll_id: String,
}

impl ShopSearchParams {
    pub fn from_json(v: &Value) -> Self {
        let keyword = v["keyword"].as_str().unwrap_or("").trim().to_string();
        let shop_id = v["shopId"].as_i64().filter(|&n| n > 0);
        let shop_type: Vec<i64> = if let Some(arr) = v["shopType"].as_array() {
            arr.iter()
                .filter_map(|x| x.as_i64())
                .filter(|n| matches!(n, 1 | 2 | 4))
                .collect()
        } else if let Some(n) = v["shopType"].as_i64().filter(|n| matches!(n, 1 | 2 | 4)) {
            vec![n]
        } else {
            vec![]
        };
        let is_key_seller = v["isKeySeller"] == true;
        let sort_type = v["sortType"].as_i64().filter(|n| (1..=3).contains(n));
        let page = v["page"].as_i64().unwrap_or(1).max(1);
        let limit = v["limit"].as_i64().unwrap_or(24).clamp(1, 50);
        let scroll_id = v["scrollId"].as_str().unwrap_or("").trim().to_string();
        Self {
            keyword,
            shop_id,
            shop_type,
            is_key_seller,
            sort_type,
            page,
            limit,
            scroll_id,
        }
    }
}

pub fn sign_payload(app_id: &str, secret: &str, timestamp: i64, payload_str: &str) -> String {
    let factor = format!("{app_id}{timestamp}{payload_str}{secret}");
    let digest = Sha256::digest(factor.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn authorization_header(app_id: &str, secret: &str, timestamp: i64, payload_str: &str) -> String {
    let sig = sign_payload(app_id, secret, timestamp, payload_str);
    format!("SHA256 Credential={app_id}, Timestamp={timestamp}, Signature={sig}")
}

fn parse_numeric_pair(s: &str, sep: char) -> Option<(i64, i64)> {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let mut j = i;
            while j < bytes.len() && bytes[j].is_ascii_digit() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == sep as u8 && j - i >= 5 {
                let mut k = j + 1;
                while k < bytes.len() && bytes[k].is_ascii_digit() {
                    k += 1;
                }
                if k - (j + 1) >= 5 {
                    if let (Ok(a), Ok(b)) = (s[i..j].parse::<i64>(), s[j + 1..k].parse::<i64>()) {
                        return Some((a, b));
                    }
                }
            }
            i = j;
        } else {
            i += 1;
        }
    }
    None
}

fn extract_dot_item_pair(path: &str) -> Option<(i64, i64)> {
    // Handles URL paths like /Ten-san-pham-i.228135375.987654321
    for idx in path.match_indices("i.") {
        let rest = &path[idx.0 + 2..];
        if let Some(pair) = parse_numeric_pair(rest, '.') {
            if rest.starts_with(&pair.0.to_string()) {
                return Some(pair);
            }
        }
    }
    None
}

fn extract_slash_pair(path: &str) -> Option<(i64, i64)> {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    for win in segs.windows(2) {
        if win[0].len() >= 5
            && win[1].len() >= 5
            && win[0].bytes().all(|b| b.is_ascii_digit())
            && win[1].bytes().all(|b| b.is_ascii_digit())
        {
            if let (Ok(a), Ok(b)) = (win[0].parse::<i64>(), win[1].parse::<i64>()) {
                return Some((a, b));
            }
        }
    }
    None
}

fn extract_shop_id_from_path(path: &str) -> Option<i64> {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    for win in segs.windows(2) {
        if win[0].eq_ignore_ascii_case("shop")
            && win[1].len() >= 4
            && win[1].bytes().all(|b| b.is_ascii_digit())
        {
            if let Ok(sid) = win[1].parse::<i64>() {
                return Some(sid);
            }
        }
    }
    None
}

fn looks_like_shopee_url_without_scheme(s: &str) -> bool {
    let lower = s.to_ascii_lowercase();
    !lower.contains(' ')
        && (lower.starts_with("shopee.vn/")
            || lower.starts_with("www.shopee.vn/")
            || lower.starts_with("m.shopee.vn/")
            || lower.starts_with("mall.shopee.vn/")
            || lower.starts_with("s.shopee.vn/")
            || lower.starts_with("vn.shp.ee/")
            || lower.starts_with("shp.ee/")
            || lower.starts_with("shope.ee/"))
}

/// Pure-Rust classifier for raw keywords, numeric shop IDs, Shopee product/shop links, and short links.
pub fn parse_shopee_input(raw: &str) -> ParsedShopeeInput {
    parse_shopee_input_depth(raw, 0)
}

fn parse_shopee_input_depth(raw: &str, depth: u8) -> ParsedShopeeInput {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return ParsedShopeeInput::Keyword {
            text: String::new(),
        };
    }
    if trimmed.len() >= 4 && trimmed.bytes().all(|b| b.is_ascii_digit()) {
        if let Ok(shop_id) = trimmed.parse::<i64>() {
            if shop_id > 0 {
                return ParsedShopeeInput::ShopId {
                    shop_id,
                    canonical_url: format!("https://shopee.vn/shop/{shop_id}"),
                };
            }
        }
    }

    let candidate_url = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if looks_like_shopee_url_without_scheme(trimmed) {
        format!("https://{trimmed}")
    } else {
        return ParsedShopeeInput::Keyword {
            text: trimmed.to_string(),
        };
    };

    let Ok(parsed) = url::Url::parse(&candidate_url) else {
        return ParsedShopeeInput::Keyword {
            text: trimmed.to_string(),
        };
    };

    if depth < 2 {
        for (k, v) in parsed.query_pairs() {
            if matches!(k.as_ref(), "origin_link" | "redir" | "url" | "target_url") {
                let inner = v.trim();
                if inner.starts_with("http://")
                    || inner.starts_with("https://")
                    || looks_like_shopee_url_without_scheme(inner)
                {
                    let inner_res = parse_shopee_input_depth(inner, depth + 1);
                    if !matches!(inner_res, ParsedShopeeInput::Keyword { .. }) {
                        return inner_res;
                    }
                }
            }
        }
    }

    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    if SHORT_LINK_HOSTS
        .iter()
        .any(|h| host == *h || host.ends_with(&format!(".{h}")))
    {
        return ParsedShopeeInput::ShortLink { url: candidate_url };
    }

    if !host.contains("shopee.") {
        return ParsedShopeeInput::Keyword {
            text: trimmed.to_string(),
        };
    }

    let path = parsed.path();
    if let Some((shop_id, item_id)) =
        extract_dot_item_pair(path).or_else(|| extract_slash_pair(path))
    {
        return ParsedShopeeInput::Product {
            shop_id,
            item_id,
            canonical_url: format!("https://shopee.vn/product/{shop_id}/{item_id}"),
        };
    }

    if let Some(shop_id) = extract_shop_id_from_path(path) {
        return ParsedShopeeInput::ShopId {
            shop_id,
            canonical_url: format!("https://shopee.vn/shop/{shop_id}"),
        };
    }

    let lower_path = path.to_ascii_lowercase();
    if lower_path.contains("universal-link") {
        return ParsedShopeeInput::ShortLink { url: candidate_url };
    }

    if let Some(first_seg) = path.split('/').find(|s| !s.trim().is_empty()) {
        let username = first_seg.trim().trim_start_matches('@');
        let lower_u = username.to_ascii_lowercase();
        let valid_chars = username
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'));
        if username.len() >= 2
            && valid_chars
            && !RESERVED_SHOPEE_PATHS.contains(&lower_u.as_str())
        {
            return ParsedShopeeInput::ShopUsername {
                username: username.to_string(),
                canonical_url: format!("https://shopee.vn/{username}"),
            };
        }
    }

    ParsedShopeeInput::ShortLink { url: candidate_url }
}

pub fn build_product_offer_query(
    params: &SearchParams,
    include_extended_args: bool,
    fields: &str,
) -> Result<Value> {
    build_product_offer_query_with_mode(params, ProductQueryMode::DirectIds, include_extended_args, fields)
}

pub fn build_product_offer_query_with_mode(
    params: &SearchParams,
    mode: ProductQueryMode,
    include_extended_args: bool,
    fields: &str,
) -> Result<Value> {
    let mut args = Vec::new();
    if !params.keyword.is_empty() {
        let escaped = serde_json::to_string(&params.keyword)?;
        args.push(format!("keyword: {escaped}"));
    }

    let has_scoped_filter = !params.keyword.is_empty()
        || params.shop_id.is_some()
        || params.item_id.is_some()
        || params.product_cat_id.is_some()
        || params.match_id.is_some();

    match mode {
        ProductQueryMode::DirectIds => {
            if let Some(cat_id) = params.product_cat_id {
                args.push(format!("productCatId: {cat_id}"));
            }
            if let Some(shop_id) = params.shop_id {
                args.push(format!("shopId: {shop_id}"));
            }
            if let Some(match_id) = params.match_id {
                args.push(format!("matchId: {match_id}"));
            }
            if let Some(list_type) = params.list_type {
                // Omit listType: 0 when keyword or explicit IDs/categories are provided
                // because Shopee productOfferV2 can return empty/unfiltered results when
                // listType: 0 conflicts with scoped search filters.
                let skip_zero_feed = list_type == 0 && has_scoped_filter;
                let skip_unpaired_shop = list_type == 5 && params.match_id.is_none();
                if !skip_zero_feed && !skip_unpaired_shop {
                    args.push(format!("listType: {list_type}"));
                }
            } else if include_extended_args && params.product_cat_id.is_some() {
                args.push("listType: 4".to_string());
            }
        }
        ProductQueryMode::MatchIdListType => {
            if let Some(shop_id) = params.shop_id {
                args.push("listType: 5".to_string());
                args.push(format!("matchId: {shop_id}"));
                if let Some(cat_id) = params.product_cat_id {
                    args.push(format!("productCatId: {cat_id}"));
                }
            } else if let Some(cat_id) = params.product_cat_id {
                args.push("listType: 4".to_string());
                args.push(format!("matchId: {cat_id}"));
            } else if let Some(match_id) = params.match_id {
                let lt = params.list_type.unwrap_or(5);
                args.push(format!("listType: {lt}"));
                args.push(format!("matchId: {match_id}"));
            } else if let Some(list_type) = params.list_type {
                args.push(format!("listType: {list_type}"));
            }
        }
    }

    if let Some(item_id) = params.item_id {
        args.push(format!("itemId: {item_id}"));
    }
    if let Some(sort_type) = params.sort_type {
        args.push(format!("sortType: {sort_type}"));
    }
    if include_extended_args {
        if params.is_ams_offer {
            args.push("isAMSOffer: true".to_string());
        }
        if params.is_key_seller {
            args.push("isKeySeller: true".to_string());
        }
        if !params.scroll_id.is_empty() {
            let escaped = serde_json::to_string(&params.scroll_id)?;
            args.push(format!("scrollId: {escaped}"));
        }
    }
    args.push(format!("page: {}", params.page));
    args.push(format!("limit: {}", params.limit));

    let arg_clause = args.join(", ");
    let page_info_fields = if include_extended_args {
        "page limit hasNextPage scrollId"
    } else {
        "page limit hasNextPage"
    };
    let query = format!(
        "query {{ productOfferV2({arg_clause}) {{ nodes {{ {fields} }} pageInfo {{ {page_info_fields} }} }} }}"
    );
    Ok(json!({ "query": query }))
}

pub fn build_shop_offer_query(
    params: &ShopSearchParams,
    include_extended_args: bool,
    fields: &str,
) -> Result<Value> {
    let mut args = Vec::new();
    if !params.keyword.is_empty() {
        let escaped = serde_json::to_string(&params.keyword)?;
        args.push(format!("keyword: {escaped}"));
    }
    if let Some(shop_id) = params.shop_id {
        args.push(format!("shopId: {shop_id}"));
    }
    if !params.shop_type.is_empty() {
        let joined = params
            .shop_type
            .iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(",");
        args.push(format!("shopType: [{joined}]"));
    }
    if include_extended_args {
        if params.is_key_seller {
            args.push("isKeySeller: true".to_string());
        }
        if !params.scroll_id.is_empty() {
            let escaped = serde_json::to_string(&params.scroll_id)?;
            args.push(format!("scrollId: {escaped}"));
        }
    }
    if let Some(sort_type) = params.sort_type {
        args.push(format!("sortType: {sort_type}"));
    }
    args.push(format!("page: {}", params.page));
    args.push(format!("limit: {}", params.limit));

    let arg_clause = args.join(", ");
    let page_info_fields = if include_extended_args {
        "page limit hasNextPage scrollId"
    } else {
        "page limit hasNextPage"
    };
    let query = format!(
        "query {{ shopOfferV2({arg_clause}) {{ nodes {{ {fields} }} pageInfo {{ {page_info_fields} }} }} }}"
    );
    Ok(json!({ "query": query }))
}

fn parse_number(v: &Value) -> f64 {
    if let Some(n) = v.as_f64() {
        return n;
    }
    if let Some(s) = v.as_str() {
        let cleaned: String = s
            .trim()
            .trim_end_matches('%')
            .chars()
            .filter(|c| c.is_ascii_digit() || *c == '.' || *c == '-')
            .collect();
        if let Ok(n) = cleaned.parse::<f64>() {
            return n;
        }
    }
    0.0
}

fn rate_to_percent(raw: &Value) -> f64 {
    let val = parse_number(raw);
    if val <= 0.0 {
        return 0.0;
    }
    let pct = if val <= 1.0 { val * 100.0 } else { val };
    (pct * 100.0).round() / 100.0
}

pub fn normalize_node(node: &Value) -> Value {
    let item_id = node["itemId"]
        .as_i64()
        .or_else(|| node["itemId"].as_str().and_then(|s| s.parse().ok()))
        .or_else(|| node["productId"].as_i64())
        .or_else(|| node["productId"].as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0);
    let shop_id = node["shopId"]
        .as_i64()
        .or_else(|| node["shopId"].as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0);

    let price_fallback = parse_number(&node["price"]);
    let price_min = {
        let p = parse_number(&node["priceMin"]);
        if p > 0.0 { p } else { price_fallback }
    };
    let price_max = {
        let p = parse_number(&node["priceMax"]);
        if p > 0.0 { p } else { price_min }
    };

    let commission_rate_pct = rate_to_percent(&node["commissionRate"]);
    let seller_rate_pct = rate_to_percent(&node["sellerCommissionRate"]);
    let shopee_rate_pct = rate_to_percent(&node["shopeeCommissionRate"]);
    let commission_amount = {
        let raw = parse_number(&node["commission"]);
        if raw > 0.0 {
            raw.round()
        } else if price_min > 0.0 && commission_rate_pct > 0.0 {
            (price_min * commission_rate_pct / 100.0).round()
        } else {
            0.0
        }
    };

    let sales = node["sales"]
        .as_i64()
        .or_else(|| node["soldCount"].as_i64())
        .or_else(|| node["sales"].as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0);
    let rating_star = parse_number(&node["ratingStar"]);
    let price_discount_rate = parse_number(&node["priceDiscountRate"]).round() as i64;

    let raw_product_link = node["productLink"].as_str().unwrap_or("").trim();
    let product_url = if !raw_product_link.is_empty() {
        raw_product_link.to_string()
    } else if shop_id > 0 && item_id > 0 {
        format!("https://shopee.vn/product/{shop_id}/{item_id}")
    } else {
        node["offerLink"].as_str().unwrap_or("").trim().to_string()
    };

    let cat_ids: Vec<i64> = node["productCatIds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .collect();

    let shop_type: Vec<i64> = if let Some(arr) = node["shopType"].as_array() {
        arr.iter().filter_map(|x| x.as_i64()).collect()
    } else if let Some(n) = node["shopType"].as_i64() {
        vec![n]
    } else {
        vec![]
    };

    json!({
        "itemId": item_id,
        "shopId": shop_id,
        "productName": node["productName"].as_str().unwrap_or("").trim(),
        "productUrl": product_url,
        "offerLink": node["offerLink"].as_str().unwrap_or("").trim(),
        "imageUrl": node["imageUrl"].as_str().unwrap_or("").trim(),
        "priceMin": price_min.round(),
        "priceMax": price_max.round(),
        "priceDiscountRate": price_discount_rate,
        "commissionRatePct": commission_rate_pct,
        "sellerCommissionRatePct": seller_rate_pct,
        "shopeeCommissionRatePct": shopee_rate_pct,
        "commissionAmount": commission_amount,
        "sales": sales,
        "ratingStar": (rating_star * 100.0).round() / 100.0,
        "shopName": node["shopName"].as_str().unwrap_or("").trim(),
        "shopType": shop_type,
        "productCatIds": cat_ids,
        "periodStartTime": node["periodStartTime"],
        "periodEndTime": node["periodEndTime"],
    })
}

async fn send_graphql(
    client: &reqwest::Client,
    endpoint: &str,
    app_id: &str,
    secret: &str,
    payload: &Value,
) -> Result<Value> {
    let payload_str = serde_json::to_string(payload)?;
    let timestamp = chrono::Utc::now().timestamp();
    let auth = authorization_header(app_id, secret, timestamp, &payload_str);

    let resp = client
        .post(endpoint)
        .header("Content-Type", "application/json")
        .header("Authorization", auth)
        .body(payload_str)
        .send()
        .await
        .context("Không thể kết nối tới Shopee Affiliate Open API")?;

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let parsed: Value = serde_json::from_str(&text).with_context(|| {
        format!("Shopee API phản hồi không hợp lệ (HTTP {status}): {}", text.chars().take(220).collect::<String>())
    })?;

    if !status.is_success() {
        let msg = parsed["errors"][0]["message"]
            .as_str()
            .or_else(|| parsed["message"].as_str())
            .unwrap_or(&text);
        bail!("Lỗi Shopee Affiliate API (HTTP {status}): {msg}");
    }
    Ok(parsed)
}

fn is_schema_validation_error(parsed: &Value) -> Option<String> {
    let errs = parsed["errors"].as_array()?;
    if errs.is_empty() {
        return None;
    }
    let msg = errs
        .iter()
        .filter_map(|e| e["message"].as_str())
        .collect::<Vec<_>>()
        .join("; ");
    let lower = msg.to_lowercase();
    if lower.contains("cannot query field")
        || lower.contains("unknown argument")
        || lower.contains("unknown field")
        || lower.contains("has no field")
        || lower.contains("doesn't exist")
        || lower.contains("not defined")
        || lower.contains("invalid field")
        || lower.contains("validation")
    {
        Some(msg)
    } else {
        None
    }
}

fn format_graphql_errors(parsed: &Value) -> String {
    let Some(errs) = parsed["errors"].as_array() else {
        return "Shopee Affiliate API trả về lỗi không xác định".to_string();
    };
    let mut parts = Vec::new();
    for err in errs {
        let code = err["extensions"]["code"].as_i64().unwrap_or(0);
        let msg = err["message"].as_str().unwrap_or("Unknown error");
        let hint = match code {
            10020 => "Sai App ID hoặc Chữ ký (Signature) — kiểm tra lại App ID & Secret Key.",
            10021 => "Sai định dạng Timestamp hoặc Request đã quá hạn — kiểm tra đồng hồ hệ thống.",
            10030 => "Vượt giới hạn tốc độ Shopee API (Rate limit) — chờ vài giây rồi thử lại.",
            _ => "",
        };
        if hint.is_empty() {
            parts.push(msg.to_string());
        } else {
            parts.push(format!("{hint} ({msg})"));
        }
    }
    parts.join(" | ")
}

pub fn normalize_shop_node(node: &Value) -> Value {
    let shop_id = node["shopId"]
        .as_i64()
        .or_else(|| node["shopId"].as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0);
    let commission_rate_pct = rate_to_percent(&node["commissionRate"]);
    let seller_comm_cove_ratio_pct = rate_to_percent(&node["sellerCommCoveRatio"]);
    let rating_star = parse_number(&node["ratingStar"]);
    let remaining_budget = node["remainingBudget"]
        .as_i64()
        .or_else(|| node["remainingBudget"].as_str().and_then(|s| s.parse().ok()));

    let shop_type: Vec<i64> = if let Some(arr) = node["shopType"].as_array() {
        arr.iter().filter_map(|x| x.as_i64()).collect()
    } else if let Some(n) = node["shopType"].as_i64() {
        vec![n]
    } else {
        vec![]
    };

    let original_link = node["originalLink"].as_str().unwrap_or("").trim();
    let shop_url = if !original_link.is_empty() {
        original_link.to_string()
    } else if shop_id > 0 {
        format!("https://shopee.vn/shop/{shop_id}")
    } else {
        String::new()
    };

    json!({
        "shopId": shop_id,
        "shopName": node["shopName"].as_str().unwrap_or("").trim(),
        "commissionRatePct": commission_rate_pct,
        "sellerCommCoveRatioPct": seller_comm_cove_ratio_pct,
        "ratingStar": (rating_star * 100.0).round() / 100.0,
        "shopType": shop_type,
        "imageUrl": node["imageUrl"].as_str().unwrap_or("").trim(),
        "originalLink": shop_url,
        "offerLink": node["offerLink"].as_str().unwrap_or("").trim(),
        "remainingBudget": remaining_budget,
        "periodStartTime": node["periodStartTime"],
        "periodEndTime": node["periodEndTime"],
    })
}

fn require_credentials(app_id: &str, secret: &str) -> Result<(&'static str, String, String)> {
    let id = app_id.trim().to_string();
    let sec = secret.trim().to_string();
    if id.is_empty() || sec.is_empty() {
        bail!("Chưa nhập Shopee Affiliate App ID hoặc Secret Key (lấy tại https://affiliate.shopee.vn/open_api/home).");
    }
    Ok(("ok", id, sec))
}

async fn execute_graphql_attempts(
    client: &reqwest::Client,
    endpoint: &str,
    app_id: &str,
    secret: &str,
    payloads: Vec<Value>,
) -> std::result::Result<Value, (bool, anyhow::Error)> {
    let mut last_parsed = Value::Null;
    let mut saw_schema_error = false;
    let len = payloads.len();
    for (idx, payload) in payloads.into_iter().enumerate() {
        let parsed = send_graphql(client, endpoint, app_id, secret, &payload)
            .await
            .map_err(|e| (false, e))?;
        if is_schema_validation_error(&parsed).is_some() {
            saw_schema_error = true;
            last_parsed = parsed;
            if idx + 1 < len {
                continue;
            }
            return Err((true, anyhow::anyhow!("{}", format_graphql_errors(&last_parsed))));
        }
        if parsed["errors"].as_array().is_some_and(|e| !e.is_empty()) {
            return Err((false, anyhow::anyhow!("{}", format_graphql_errors(&parsed))));
        }
        return Ok(parsed);
    }
    Err((saw_schema_error, anyhow::anyhow!("{}", format_graphql_errors(&last_parsed))))
}

fn build_product_attempt_payloads(params: &SearchParams, mode: ProductQueryMode) -> Result<Vec<Value>> {
    let attempts = [
        (true, FULL_NODE_FIELDS),
        (false, CORE_NODE_FIELDS),
        (false, MINIMAL_NODE_FIELDS),
        (false, LEGACY_NODE_FIELDS),
    ];
    let mut out = Vec::with_capacity(attempts.len());
    for (ext, fields) in attempts {
        out.push(build_product_offer_query_with_mode(params, mode, ext, fields)?);
    }
    Ok(out)
}

fn format_product_search_result(
    parsed: &Value,
    params: &SearchParams,
    relaxed: bool,
    relaxed_reason: Option<&str>,
) -> Value {
    let offer = &parsed["data"]["productOfferV2"];
    let nodes = offer["nodes"]
        .as_array()
        .map(|arr| arr.iter().map(normalize_node).collect::<Vec<_>>())
        .unwrap_or_default();
    let raw_count = nodes.len();
    let page_info = json!({
        "page": offer["pageInfo"]["page"].as_i64().unwrap_or(params.page),
        "limit": offer["pageInfo"]["limit"].as_i64().unwrap_or(params.limit),
        "hasNextPage": offer["pageInfo"]["hasNextPage"].as_bool().unwrap_or(false),
        "scrollId": offer["pageInfo"]["scrollId"].as_str().unwrap_or(""),
    });
    json!({
        "ok": true,
        "nodes": nodes,
        "pageInfo": page_info,
        "meta": {
            "rawCount": raw_count,
            "relaxed": relaxed,
            "relaxedReason": relaxed_reason.unwrap_or(""),
        }
    })
}

pub async fn search_products(
    client: &reqwest::Client,
    app_id: &str,
    secret: &str,
    params: &SearchParams,
) -> Result<Value> {
    search_products_with_endpoint(client, SHOPEE_AFFILIATE_ENDPOINT, app_id, secret, params).await
}

pub async fn search_products_with_endpoint(
    client: &reqwest::Client,
    endpoint: &str,
    app_id: &str,
    secret: &str,
    params: &SearchParams,
) -> Result<Value> {
    let (_, app_id, secret) = require_credentials(app_id, secret)?;
    let primary_mode = if params.match_id.is_some() {
        ProductQueryMode::MatchIdListType
    } else {
        ProductQueryMode::DirectIds
    };
    let can_switch_mode = params.match_id.is_none()
        && (params.shop_id.is_some() || params.product_cat_id.is_some());

    let primary_payloads = build_product_attempt_payloads(params, primary_mode)?;
    match execute_graphql_attempts(client, endpoint, &app_id, &secret, primary_payloads).await {
        Ok(parsed) => {
            let formatted = format_product_search_result(&parsed, params, false, None);
            let is_empty_first_page = formatted["nodes"]
                .as_array()
                .is_some_and(|arr| arr.is_empty())
                && params.page == 1;

            if is_empty_first_page && can_switch_mode {
                let alt_payloads = build_product_attempt_payloads(params, ProductQueryMode::MatchIdListType)?;
                if let Ok(alt_parsed) = execute_graphql_attempts(client, endpoint, &app_id, &secret, alt_payloads).await {
                    let alt_formatted = format_product_search_result(&alt_parsed, params, false, None);
                    if alt_formatted["nodes"].as_array().is_some_and(|arr| !arr.is_empty()) {
                        return Ok(alt_formatted);
                    }
                }
            }

            // If keyword search returned 0 items with strict listType or sortType (e.g. sortType: 5),
            // automatically retry once with relevance sortType (1) and no listType restriction.
            let can_relax_keyword = is_empty_first_page
                && !params.keyword.is_empty()
                && (params.sort_type != Some(1) || params.list_type.is_some_and(|lt| lt > 0));
            if can_relax_keyword {
                let mut relaxed_params = params.clone();
                relaxed_params.list_type = None;
                relaxed_params.sort_type = Some(1);
                let relaxed_payloads = build_product_attempt_payloads(&relaxed_params, primary_mode)?;
                if let Ok(relaxed_parsed) = execute_graphql_attempts(client, endpoint, &app_id, &secret, relaxed_payloads).await {
                    let relaxed_formatted = format_product_search_result(
                        &relaxed_parsed,
                        &relaxed_params,
                        true,
                        Some("Bộ lọc sắp xếp/nguồn vừa trả 0 SP — đã tự chuyển sang Liên quan nhất để tìm thấy kết quả."),
                    );
                    if relaxed_formatted["nodes"].as_array().is_some_and(|arr| !arr.is_empty()) {
                        return Ok(relaxed_formatted);
                    }
                }
            }

            Ok(formatted)
        }
        Err((saw_schema_err, primary_err)) => {
            if saw_schema_err && can_switch_mode {
                let alt_payloads = build_product_attempt_payloads(params, ProductQueryMode::MatchIdListType)?;
                if let Ok(alt_parsed) = execute_graphql_attempts(client, endpoint, &app_id, &secret, alt_payloads).await {
                    return Ok(format_product_search_result(&alt_parsed, params, false, None));
                }
            }
            Err(primary_err)
        }
    }
}

pub async fn search_shops(
    client: &reqwest::Client,
    app_id: &str,
    secret: &str,
    params: &ShopSearchParams,
) -> Result<Value> {
    search_shops_with_endpoint(client, SHOPEE_AFFILIATE_ENDPOINT, app_id, secret, params).await
}

pub async fn search_shops_with_endpoint(
    client: &reqwest::Client,
    endpoint: &str,
    app_id: &str,
    secret: &str,
    params: &ShopSearchParams,
) -> Result<Value> {
    let (_, app_id, secret) = require_credentials(app_id, secret)?;
    let payloads = vec![
        build_shop_offer_query(params, true, FULL_SHOP_FIELDS)?,
        build_shop_offer_query(params, false, CORE_SHOP_FIELDS)?,
    ];
    let parsed = execute_graphql_attempts(client, endpoint, &app_id, &secret, payloads)
        .await
        .map_err(|(_, e)| e)?;
    let offer = &parsed["data"]["shopOfferV2"];
    let nodes = offer["nodes"]
        .as_array()
        .map(|arr| arr.iter().map(normalize_shop_node).collect::<Vec<_>>())
        .unwrap_or_default();
    let page_info = json!({
        "page": offer["pageInfo"]["page"].as_i64().unwrap_or(params.page),
        "limit": offer["pageInfo"]["limit"].as_i64().unwrap_or(params.limit),
        "hasNextPage": offer["pageInfo"]["hasNextPage"].as_bool().unwrap_or(false),
        "scrollId": offer["pageInfo"]["scrollId"].as_str().unwrap_or(""),
    });
    Ok(json!({
        "ok": true,
        "nodes": nodes,
        "pageInfo": page_info,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::post, Json, Router};
    use tokio::net::TcpListener;

    #[test]
    fn sha256_signature_matches_shopee_spec() {
        let app_id = "123456";
        let secret = "my_secret_key";
        let timestamp = 1700000000i64;
        let payload = r#"{"query":"{productOfferV2(limit:1){nodes{itemId}}}"}"#;
        let expected_factor = format!("{app_id}{timestamp}{payload}{secret}");
        let expected: String = Sha256::digest(expected_factor.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert_eq!(sign_payload(app_id, secret, timestamp, payload), expected);
        assert_eq!(sign_payload(app_id, secret, timestamp, payload).len(), 64);
        assert_eq!(
            authorization_header(app_id, secret, timestamp, payload),
            format!("SHA256 Credential=123456, Timestamp=1700000000, Signature={expected}")
        );
    }

    #[test]
    fn query_builder_and_normalization_handle_all_filters() {
        let params = SearchParams::from_json(&json!({
            "keyword": "máy chạy bộ",
            "sortType": 5,
            "productCatId": 100637,
            "isAMSOffer": true,
            "isKeySeller": true,
            "page": 2,
            "limit": 30
        }));
        let q = build_product_offer_query(&params, true, FULL_NODE_FIELDS).unwrap();
        let qs = q["query"].as_str().unwrap();
        assert!(qs.contains("keyword: \"máy chạy bộ\""));
        assert!(qs.contains("sortType: 5"));
        assert!(qs.contains("productCatId: 100637"));
        assert!(qs.contains("listType: 4"));
        assert!(qs.contains("isAMSOffer: true"));
        assert!(qs.contains("isKeySeller: true"));
        assert!(qs.contains("page: 2"));
        assert!(qs.contains("limit: 30"));

        let normalized = normalize_node(&json!({
            "itemId": 99887766,
            "shopId": 112233,
            "productName": "Con lăn tập bụng 4 bánh",
            "commissionRate": "0.18",
            "sellerCommissionRate": "0.10",
            "shopeeCommissionRate": "0.08",
            "priceMin": "250000",
            "priceMax": "300000",
            "sales": 1520,
            "ratingStar": 4.92,
            "shopName": "Fit VN Official"
        }));
        assert_eq!(normalized["commissionRatePct"], 18.0);
        assert_eq!(normalized["sellerCommissionRatePct"], 10.0);
        assert_eq!(normalized["shopeeCommissionRatePct"], 8.0);
        assert_eq!(normalized["commissionAmount"], 45000.0);
        assert_eq!(normalized["productUrl"], "https://shopee.vn/product/112233/99887766");
        assert_eq!(normalized["sales"], 1520);
    }

    #[tokio::test]
    async fn endpoint_search_validates_signature_and_falls_back_on_schema_error() {
        let calls = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let calls_ref = calls.clone();
        let app = Router::new().route(
            "/graphql",
            post(move |headers: axum::http::HeaderMap, body: String| {
                let c = calls_ref.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                async move {
                    let auth = headers.get("authorization").unwrap().to_str().unwrap();
                    assert!(auth.starts_with("SHA256 Credential=app_test, Timestamp="));
                    assert!(auth.contains("Signature="));
                    if c == 0 {
                        assert!(body.contains("isAMSOffer"));
                        Json(json!({
                            "errors": [{ "message": "Cannot query field 'priceDiscountRate' on type 'ProductOfferV2'" }]
                        }))
                    } else {
                        Json(json!({
                            "data": {
                                "productOfferV2": {
                                    "nodes": [{
                                        "itemId": "555111",
                                        "shopId": "222333",
                                        "productName": "Bếp củi không khói inox",
                                        "commissionRate": "0.15",
                                        "commission": "60000",
                                        "priceMin": "400000",
                                        "priceMax": "450000",
                                        "sales": 340,
                                        "ratingStar": 4.9,
                                        "offerLink": "https://shope.ee/test123",
                                        "imageUrl": "https://cf.shopee.vn/file/abc",
                                        "shopName": "Bếp Việt Store"
                                    }],
                                    "pageInfo": { "page": 1, "limit": 24, "hasNextPage": true }
                                }
                            }
                        }))
                    }
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let client = reqwest::Client::new();
        let params = SearchParams::from_json(&json!({
            "keyword": "bếp củi",
            "sortType": 5,
            "isAMSOffer": true
        }));
        let res = search_products_with_endpoint(
            &client,
            &format!("http://{addr}/graphql"),
            "app_test",
            "sec_test",
            &params,
        )
        .await
        .unwrap();

        assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 2);
        assert_eq!(res["ok"], true);
        assert_eq!(res["nodes"][0]["productName"], "Bếp củi không khói inox");
        assert_eq!(res["nodes"][0]["commissionRatePct"], 15.0);
        assert_eq!(res["nodes"][0]["commissionAmount"], 60000.0);
        assert_eq!(res["pageInfo"]["hasNextPage"], true);
    }

    #[test]
    fn parses_shop_product_shortlink_and_keyword_inputs() {
        assert_eq!(
            parse_shopee_input("228135375"),
            ParsedShopeeInput::ShopId {
                shop_id: 228135375,
                canonical_url: "https://shopee.vn/shop/228135375".to_string()
            }
        );
        assert_eq!(
            parse_shopee_input("https://shopee.vn/shop/228135375/search?page=0"),
            ParsedShopeeInput::ShopId {
                shop_id: 228135375,
                canonical_url: "https://shopee.vn/shop/228135375".to_string()
            }
        );
        assert_eq!(
            parse_shopee_input("https://shopee.vn/Ao-thun-nam-Coolmate-i.228135375.192837465?sp_atk=abc"),
            ParsedShopeeInput::Product {
                shop_id: 228135375,
                item_id: 192837465,
                canonical_url: "https://shopee.vn/product/228135375/192837465".to_string()
            }
        );
        assert_eq!(
            parse_shopee_input("https://shopee.vn/universal-link/product?origin_link=https%3A%2F%2Fshopee.vn%2Fproduct%2F111222%2F333444"),
            ParsedShopeeInput::Product {
                shop_id: 111222,
                item_id: 333444,
                canonical_url: "https://shopee.vn/product/111222/333444".to_string()
            }
        );
        assert_eq!(
            parse_shopee_input("https://shopee.vn/coolmate.vn?tab=product"),
            ParsedShopeeInput::ShopUsername {
                username: "coolmate.vn".to_string(),
                canonical_url: "https://shopee.vn/coolmate.vn".to_string()
            }
        );
        assert!(matches!(
            parse_shopee_input("https://s.shopee.vn/3L9abcXYZ"),
            ParsedShopeeInput::ShortLink { .. }
        ));
        assert!(matches!(
            parse_shopee_input("https://vn.shp.ee/xyz123"),
            ParsedShopeeInput::ShortLink { .. }
        ));
        assert!(matches!(
            parse_shopee_input("https://shopee.vn/mall"),
            ParsedShopeeInput::ShortLink { .. }
        ));
        assert_eq!(
            parse_shopee_input("giày chạy bộ"),
            ParsedShopeeInput::Keyword {
                text: "giày chạy bộ".to_string()
            }
        );
    }

    #[tokio::test]
    async fn shop_filter_falls_back_to_match_id_list_type_5_and_shop_offer_works() {
        let app = Router::new().route(
            "/graphql",
            post(move |_headers: axum::http::HeaderMap, body: String| async move {
                if body.contains("shopOfferV2") {
                    assert!(body.contains("shopType: [1,4]"));
                    return Json(json!({
                        "data": {
                            "shopOfferV2": {
                                "nodes": [{
                                    "shopId": "228135375",
                                    "shopName": "Coolmate Official",
                                    "commissionRate": "0.12",
                                    "sellerCommCoveRatio": "0.5",
                                    "ratingStar": 4.95,
                                    "shopType": [1],
                                    "imageUrl": "https://cf.shopee.vn/file/shop_logo",
                                    "originalLink": "https://shopee.vn/coolmate.vn",
                                    "offerLink": "https://s.shopee.vn/coolmate",
                                    "remainingBudget": 3
                                }],
                                "pageInfo": { "page": 1, "limit": 24, "hasNextPage": false }
                            }
                        }
                    }));
                }
                if body.contains("shopId: 228135375") && !body.contains("matchId") {
                    return Json(json!({
                        "errors": [{ "message": "Unknown argument 'shopId' on field 'productOfferV2'" }]
                    }));
                }
                assert!(body.contains("listType: 5"));
                assert!(body.contains("matchId: 228135375"));
                Json(json!({
                    "data": {
                        "productOfferV2": {
                            "nodes": [{
                                "itemId": "777888999",
                                "shopId": "228135375",
                                "productName": "Áo thun Cotton Compact",
                                "commissionRate": "0.14",
                                "priceMin": "249000",
                                "sales": 4200,
                                "ratingStar": 4.9,
                                "offerLink": "https://s.shopee.vn/item1",
                                "shopName": "Coolmate Official"
                            }],
                            "pageInfo": { "page": 1, "limit": 24, "hasNextPage": false }
                        }
                    }
                }))
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let endpoint = format!("http://{addr}/graphql");
        let client = reqwest::Client::new();

        let prod_params = SearchParams::from_json(&json!({ "shopId": 228135375 }));
        let prod_res = search_products_with_endpoint(&client, &endpoint, "app", "sec", &prod_params)
            .await
            .unwrap();
        assert_eq!(prod_res["nodes"][0]["itemId"], 777888999);
        assert_eq!(prod_res["nodes"][0]["commissionRatePct"], 14.0);

        let shop_params = ShopSearchParams::from_json(&json!({
            "keyword": "Coolmate",
            "shopType": [1, 4],
            "isKeySeller": true,
            "sortType": 2
        }));
        let shop_res = search_shops_with_endpoint(&client, &endpoint, "app", "sec", &shop_params)
            .await
            .unwrap();
        assert_eq!(shop_res["nodes"][0]["shopId"], 228135375);
        assert_eq!(shop_res["nodes"][0]["commissionRatePct"], 12.0);
        assert_eq!(shop_res["nodes"][0]["sellerCommCoveRatioPct"], 50.0);
        assert_eq!(shop_res["nodes"][0]["originalLink"], "https://shopee.vn/coolmate.vn");
    }

    #[tokio::test]
    async fn keyword_search_omits_list_type_zero_and_relaxes_empty_results() {
        let seen_queries = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let seen_ref = seen_queries.clone();
        let app = Router::new().route(
            "/graphql",
            post(move |_headers: axum::http::HeaderMap, body: String| {
                let mut guard = seen_ref.lock().unwrap();
                guard.push(body.clone());
                drop(guard);
                async move {
                    if body.contains("sortType: 5") || body.contains("listType: 2") {
                        return Json(json!({
                            "data": {
                                "productOfferV2": {
                                    "nodes": [],
                                    "pageInfo": { "page": 1, "limit": 30, "hasNextPage": false }
                                }
                            }
                        }));
                    }
                    Json(json!({
                        "data": {
                            "productOfferV2": {
                                "nodes": [{
                                    "productId": "444555666",
                                    "shopId": "123456",
                                    "productName": "Baga xe máy inox chở hàng",
                                    "commissionRate": "0.12",
                                    "price": "185000",
                                    "offerLink": "https://s.shopee.vn/baga1",
                                    "imageUrl": "https://cf.shopee.vn/file/baga"
                                }],
                                "pageInfo": { "page": 1, "limit": 30, "hasNextPage": false }
                            }
                        }
                    }))
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let endpoint = format!("http://{addr}/graphql");
        let client = reqwest::Client::new();

        // 1) Verify listType: 0 is omitted when keyword is set
        let p_zero = SearchParams::from_json(&json!({
            "keyword": "xe máy",
            "listType": 0,
            "sortType": 1
        }));
        let q_zero = build_product_offer_query_with_mode(&p_zero, ProductQueryMode::DirectIds, true, FULL_NODE_FIELDS)
            .unwrap();
        let qs_zero = q_zero["query"].as_str().unwrap();
        assert!(!qs_zero.contains("listType: 0"), "listType: 0 must be omitted when keyword is set");

        // 2) Verify strict sortType: 5 + listType: 2 returning 0 items relaxes to sortType: 1 and finds results
        let p_strict = SearchParams::from_json(&json!({
            "keyword": "baga xe máy",
            "listType": 2,
            "sortType": 5
        }));
        let res = search_products_with_endpoint(&client, &endpoint, "app", "sec", &p_strict)
            .await
            .unwrap();
        assert_eq!(res["nodes"].as_array().unwrap().len(), 1);
        assert_eq!(res["nodes"][0]["itemId"], 444555666);
        assert_eq!(res["nodes"][0]["priceMin"], 185000.0);
        assert_eq!(res["meta"]["relaxed"], true);
        assert_eq!(seen_queries.lock().unwrap().len(), 2);
    }
}
