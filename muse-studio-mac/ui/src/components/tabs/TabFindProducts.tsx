"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import {
  Search,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Copy,
  Check,
  SlidersHorizontal,
  Sparkles,
  Flame,
  Star,
  Store,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  X,
  Link2,
  Package,
  ArrowRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { api, AffiliateProductNode, AffiliateShopNode, BatchRow } from "@/lib/api"
import { ImportedShopeeProduct, selectSmartShopeeImages } from "@/lib/studio-session"

const SHOPEE_CATEGORIES: Array<{ id: string; label: string; catId?: number }> = [
  { id: "all", label: "Tất cả ngành hàng" },
  { id: "100636", label: "🏠 Nhà cửa & Đời sống", catId: 100636 },
  { id: "100010", label: "🍳 Thiết bị điện gia dụng", catId: 100010 },
  { id: "100630", label: "💄 Sắc đẹp & Mỹ phẩm", catId: 100630 },
  { id: "100017", label: "👗 Thời trang Nữ", catId: 100017 },
  { id: "100011", label: "👔 Thời trang Nam", catId: 100011 },
  { id: "100012", label: "👟 Giày dép Nam", catId: 100012 },
  { id: "100532", label: "👠 Giày dép Nữ", catId: 100532 },
  { id: "100013", label: "📱 Điện thoại & Phụ kiện", catId: 100013 },
  { id: "100644", label: "💻 Máy tính & Laptop", catId: 100644 },
  { id: "100632", label: "🍼 Mẹ & Bé", catId: 100632 },
  { id: "100637", label: "⚽ Thể thao & Du lịch", catId: 100637 },
  { id: "100001", label: "💊 Sức khỏe", catId: 100001 },
  { id: "100629", label: "🍔 Bách hóa / Thực phẩm", catId: 100629 },
  { id: "100641", label: "🚗 Ô tô & Xe máy", catId: 100641 },
  { id: "100638", label: "🧸 Đồ chơi", catId: 100638 },
]

const SORT_OPTIONS = [
  { value: "1", label: "✨ Liên quan nhất / Phổ biến" },
  { value: "2", label: "🏆 Bán chạy nhất (Đã bán)" },
  { value: "5", label: "🔥 Hoa hồng % cao nhất" },
  { value: "4", label: "💰 Giá thấp → cao" },
  { value: "3", label: "💎 Giá cao → thấp" },
]

const LOCAL_SORT_OPTIONS = [
  { value: "api", label: "Theo thứ tự API" },
  { value: "commission_vnd", label: "Tiền HH/đơn (VNĐ) cao nhất" },
  { value: "seller_rate", label: "HH thưởng Shop (Xtra %) cao nhất" },
  { value: "discount", label: "% Giảm giá sâu nhất" },
  { value: "rating", label: "Đánh giá sao cao nhất" },
]

const SHOP_SORT_OPTIONS = [
  { value: "2", label: "🔥 Hoa hồng Shop % cao nhất" },
  { value: "3", label: "🏆 Shop phổ biến / nổi bật" },
  { value: "1", label: "✨ Mới cập nhật" },
]

const SHOP_TYPE_OPTIONS = [
  { value: "all", label: "Tất cả loại Shop" },
  { value: "1", label: "🏢 Shopee Mall" },
  { value: "4", label: "👍 Shop Yêu thích+" },
  { value: "2", label: "🧡 Shop Yêu thích" },
]

const SHOP_TYPE_BADGE: Record<number, { label: string; className: string }> = {
  1: { label: "Shopee Mall", className: "bg-rose-600 text-white" },
  4: { label: "Yêu thích+", className: "bg-orange-600 text-white" },
  2: { label: "Yêu thích", className: "bg-amber-500 text-white" },
}

const BUDGET_LABEL: Record<number, { label: string; className: string }> = {
  0: { label: "Ngân sách ∞", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  3: { label: "Ngân sách tốt", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  2: { label: "Ngân sách <50%", className: "bg-amber-50 text-amber-700 border-amber-200" },
  1: { label: "Ngân sách thấp", className: "bg-rose-50 text-rose-700 border-rose-200" },
}

const looksLikeShopeeLink = (val: string) => {
  const s = val.trim().toLowerCase()
  if (!s) return false
  return (
    s.startsWith("http://") ||
    s.startsWith("https://") ||
    /(?:^|\/\/|\.)(shopee\.[a-z.]+|s\.shopee\.vn|vn\.shp\.ee|shp\.ee|shope\.ee)(?:\/|\?|$)/i.test(s) ||
    s.includes("universal-link")
  )
}

const isPureNumericId = (val: string) => /^\d{4,15}$/.test(val.trim())

const getErrorMessage = (err: unknown, fallback: string): string => {
  if (typeof err === "string" && err.trim()) return err.trim()
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === "string" && msg.trim()) return msg.trim()
  }
  return fallback
}

const buildKeywordSuggestions = (rawKw: string): string[] => {
  const kw = rawKw.trim().replace(/\s+/g, " ")
  if (!kw) return ["xe máy", "gia dụng", "thời trang"]
  const lower = kw.toLowerCase()
  const out: string[] = []
  const add = (s: string) => {
    const clean = s.trim().replace(/\s+/g, " ")
    if (clean && clean.toLowerCase() !== lower && !out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean)
    }
  }

  // Shopee VN common phrasing / synonym conversions for strict productOfferV2 search
  if (lower.includes("gác ba ga") || lower.includes("gac ba ga") || lower.includes("ba ga")) {
    add(kw.replace(/gác ba ga|gac ba ga|ba ga/gi, "baga"))
    add("baga xe máy")
    add("ba ga xe máy")
    add("cảng sau xe máy")
  }
  if (lower.includes("giá chở đồ") || lower.includes("gia cho do") || lower.includes("chở đồ")) {
    add(kw.replace(/giá chở đồ|gia cho do/gi, "baga chở hàng"))
    add("giá chở hàng xe máy")
    add("baga chở hàng")
  }
  if (/\bxe may\b/i.test(lower)) {
    add(kw.replace(/xe may/gi, "xe máy"))
  }

  const words = kw.split(" ").filter(Boolean)
  if (words.length >= 3) {
    add(words.slice(-2).join(" "))
    add(words.slice(0, 2).join(" "))
  }
  if (words.length >= 2) {
    add(words.slice(-2).join(" "))
  }

  return out.slice(0, 5)
}

const formatVnd = (n: number) =>
  n > 0 ? `${Math.round(n).toLocaleString("vi-VN")}đ` : "—"

const formatCompactCount = (n: number) => {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`
  return String(n)
}

interface TabFindProductsProps {
  existingRows: BatchRow[]
  onImportProducts: (items: ImportedShopeeProduct[], videoCountPerProduct: number) => Promise<void>
}

export const TabFindProducts: React.FC<TabFindProductsProps> = ({
  existingRows,
  onImportProducts,
}) => {
  // API credentials
  const [appId, setAppId] = useState("")
  const [secret, setSecret] = useState("")
  const [showSecret, setShowSecret] = useState(false)
  const [showApiConfig, setShowApiConfig] = useState(true)
  const [apiStatus, setApiStatus] = useState<{
    type: "idle" | "ok" | "error"
    message: string
  }>({ type: "idle", message: "" })
  const [testingApi, setTestingApi] = useState(false)

  // Search Mode & Resolved Target Context
  const [searchMode, setSearchMode] = useState<"product" | "shop">("product")
  const [resolvingLink, setResolvingLink] = useState(false)
  const [activeShop, setActiveShop] = useState<{
    shopId: number
    shopName?: string
    username?: string
  } | null>(null)
  const [resolvedProductHint, setResolvedProductHint] = useState<{
    shopId: number
    itemId?: number | null
    resolvedUrl?: string
  } | null>(null)
  const [shopCandidates, setShopCandidates] = useState<AffiliateShopNode[]>([])

  // Tier 1: Server-side API filters (Products)
  const [keyword, setKeyword] = useState("")
  const [sortType, setSortType] = useState("1")
  const [listType, setListType] = useState("0")
  const [selectedCat, setSelectedCat] = useState("all")
  const [customCatId, setCustomCatId] = useState("")
  const [shopIdFilter, setShopIdFilter] = useState("")
  const [isAMSOffer, setIsAMSOffer] = useState(false)
  const [isKeySeller, setIsKeySeller] = useState(false)
  const [pageSize, setPageSize] = useState("30")
  const [page, setPage] = useState(1)
  const [hasSearched, setHasSearched] = useState(false)
  const [lastSearchLabel, setLastSearchLabel] = useState("")
  const [searchNotice, setSearchNotice] = useState("")

  // Tier 1: Shop Search filters (shopOfferV2)
  const [shopKeyword, setShopKeyword] = useState("")
  const [shopTypeFilter, setShopTypeFilter] = useState<"all" | "1" | "2" | "4">("all")
  const [shopSortType, setShopSortType] = useState("2")
  const [shopIsKeySeller, setShopIsKeySeller] = useState(false)
  const [shopNodes, setShopNodes] = useState<AffiliateShopNode[]>([])
  const [shopPage, setShopPage] = useState(1)
  const [shopHasNextPage, setShopHasNextPage] = useState(false)
  const [copiedShopId, setCopiedShopId] = useState<number | null>(null)

  // Tier 2: Instant client-side optimization filters
  const [minCommissionPct, setMinCommissionPct] = useState<number>(0)
  const [minCommissionVnd, setMinCommissionVnd] = useState<number>(0)
  const [minSales, setMinSales] = useState<number>(0)
  const [minRating, setMinRating] = useState<number>(0)
  const [priceRange, setPriceRange] = useState<"all" | "lt100" | "100_300" | "300_1000" | "gt1000">("all")
  const [localSort, setLocalSort] = useState("api")

  // Results & selection
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState("")
  const [nodes, setNodes] = useState<AffiliateProductNode[]>([])
  const [hasNextPage, setHasNextPage] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [videoCountPerProduct, setVideoCountPerProduct] = useState(1)

  // Batch extraction + import state
  const [importing, setImporting] = useState(false)
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0, currentTitle: "", fallbackCount: 0 })
  const cancelImportRef = useRef(false)

  // Load saved Shopee Affiliate credentials
  useEffect(() => {
    api
      .getSettings()
      .then((res) => {
        const s = res?.settings || {}
        const savedId = String(s.shopeeAffiliateAppId || "")
        const savedSec = String(s.shopeeAffiliateSecret || "")
        if (savedId) setAppId(savedId)
        if (savedSec) setSecret(savedSec)
        if (savedId && savedSec) {
          setShowApiConfig(false)
          setApiStatus({ type: "ok", message: "Đã lưu sẵn App ID & Secret Shopee Affiliate." })
        }
      })
      .catch(() => {})
  }, [])

  // Detect products already inside Studio batchRows
  const existingItemKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const r of existingRows) {
      const url = (r.shopeeUrl || "").trim()
      if (!url) continue
      keys.add(url.toLowerCase())
      const m = url.match(/\/(\d{5,15})\/(\d{5,15})/) || url.match(/i\.(\d+)\.(\d+)/)
      if (m) keys.add(`${m[1]}_${m[2]}`)
    }
    return keys
  }, [existingRows])

  const isAlreadyInStudio = (item: AffiliateProductNode) => {
    if (item.shopId > 0 && item.itemId > 0 && existingItemKeys.has(`${item.shopId}_${item.itemId}`)) {
      return true
    }
    return Boolean(item.productUrl && existingItemKeys.has(item.productUrl.toLowerCase()))
  }

  const handleSaveAndTestApi = async () => {
    const cleanId = appId.trim()
    const cleanSecret = secret.trim()
    if (!cleanId || !cleanSecret) {
      setApiStatus({ type: "error", message: "Vui lòng nhập đầy đủ App ID và Secret Key." })
      return
    }
    setTestingApi(true)
    setApiStatus({ type: "idle", message: "Đang kiểm tra kết nối..." })
    try {
      await api.updateSettings({
        shopeeAffiliateAppId: cleanId,
        shopeeAffiliateSecret: cleanSecret,
      })
      const res = await api.testShopeeAffiliate({ appId: cleanId, secret: cleanSecret })
      setApiStatus({
        type: (res.sampleCount ?? 1) > 0 ? "ok" : "error",
        message: res.message || "Kết nối Shopee Affiliate Open API thành công!",
      })
      if ((res.sampleCount ?? 1) > 0) {
        setShowApiConfig(false)
        void runSearch(1, cleanId, cleanSecret)
      }
    } catch (err: unknown) {
      setApiStatus({
        type: "error",
        message: getErrorMessage(err, "Không thể xác thực Shopee Affiliate Open API."),
      })
    } finally {
      setTestingApi(false)
    }
  }

  const executeProductQuery = async (opts: {
    targetPage: number
    appIdOverride?: string
    secretOverride?: string
    keywordOverride?: string
    shopIdOverride?: number | null
    itemIdOverride?: number | null
    listTypeOverride?: number | null
    sortTypeOverride?: number
  }) => {
    const catNum =
      customCatId.trim() !== ""
        ? parseInt(customCatId.trim(), 10)
        : selectedCat !== "all"
        ? parseInt(selectedCat, 10)
        : undefined
    const kwClean = (opts.keywordOverride !== undefined ? opts.keywordOverride : keyword).trim()
    const sidClean = opts.shopIdOverride !== undefined ? opts.shopIdOverride : activeShop?.shopId || null
    const parsedUiList = parseInt(listType, 10)
    const effectiveListType =
      opts.listTypeOverride !== undefined
        ? opts.listTypeOverride ?? undefined
        : kwClean || sidClean || (Number.isFinite(catNum) && (catNum || 0) > 0) || opts.itemIdOverride
        ? parsedUiList > 0
          ? parsedUiList
          : undefined
        : parsedUiList

    const labelParts = [
      kwClean ? `"${kwClean}"` : "",
      sidClean ? `Shop #${sidClean}` : "",
      opts.itemIdOverride ? `SP #${opts.itemIdOverride}` : "",
      Number.isFinite(catNum) && (catNum || 0) > 0 ? `Cat #${catNum}` : "",
    ].filter(Boolean)
    setLastSearchLabel(labelParts.join(" • ") || "Top sản phẩm Affiliate")

    const res = await api.searchShopeeAffiliate({
      appId: opts.appIdOverride ?? (appId.trim() || undefined),
      secret: opts.secretOverride ?? (secret.trim() || undefined),
      keyword: kwClean || undefined,
      sortType: opts.sortTypeOverride ?? parseInt(sortType, 10),
      listType: effectiveListType,
      productCatId: Number.isFinite(catNum) && (catNum || 0) > 0 ? catNum : undefined,
      shopId: sidClean && sidClean > 0 ? sidClean : undefined,
      itemId: opts.itemIdOverride && opts.itemIdOverride > 0 ? opts.itemIdOverride : undefined,
      isAMSOffer: isAMSOffer || undefined,
      isKeySeller: isKeySeller || undefined,
      page: opts.targetPage,
      limit: parseInt(pageSize, 10) || 30,
    })
    const list = Array.isArray(res.nodes) ? res.nodes : []
    setNodes(list)
    setHasSearched(true)
    setSearchNotice(res.meta?.relaxed && res.meta?.relaxedReason ? res.meta.relaxedReason : "")
    setHasNextPage(Boolean(res.pageInfo?.hasNextPage))
    setPage(opts.targetPage)
    // Auto-fill shopName onto activeShop if returned from API
    if (sidClean && list.length > 0 && list[0].shopName) {
      setActiveShop((prev) =>
        prev && prev.shopId === sidClean && !prev.shopName
          ? { ...prev, shopName: list[0].shopName }
          : prev
      )
    }
  }

  const openShopProducts = async (shopId: number, shopName?: string, username?: string) => {
    setSearchMode("product")
    setLoading(true)
    setSearchError("")
    setSearchNotice("")
    setResolvedProductHint(null)
    setShopCandidates([])
    const nextKeyword = looksLikeShopeeLink(keyword) ? "" : keyword.trim()
    if (looksLikeShopeeLink(keyword)) {
      setKeyword("")
    }
    setActiveShop({ shopId, shopName, username })
    setShopIdFilter(String(shopId))
    try {
      await executeProductQuery({
        targetPage: 1,
        keywordOverride: nextKeyword,
        shopIdOverride: shopId,
        itemIdOverride: null,
        listTypeOverride: null,
      })
    } catch (err: unknown) {
      setSearchError(getErrorMessage(err, "Lỗi lấy danh sách sản phẩm của Shop."))
    } finally {
      setLoading(false)
    }
  }

  const clearShopFilter = () => {
    setActiveShop(null)
    setShopIdFilter("")
    setShopCandidates([])
  }

  const runSearch = async (
    targetPage = 1,
    overrideAppId?: string,
    overrideSecret?: string,
    overrideKeyword?: string,
    overrideListType?: string,
    overrideSortType?: string
  ) => {
    setLoading(true)
    setSearchError("")
    setSearchNotice("")
    if (targetPage === 1) {
      setShopCandidates([])
    }
    const cleanId = overrideAppId ?? (appId.trim() || undefined)
    const cleanSecret = overrideSecret ?? (secret.trim() || undefined)

    try {
      let effectiveKeyword = (overrideKeyword !== undefined ? overrideKeyword : keyword).trim()
      if (overrideKeyword !== undefined) {
        setKeyword(overrideKeyword)
      }
      if (overrideListType !== undefined) {
        setListType(overrideListType)
      }
      if (overrideSortType !== undefined) {
        setSortType(overrideSortType)
      }
      let effectiveShopId: number | null = activeShop?.shopId || null
      let effectiveItemId: number | null =
        targetPage > 1 && resolvedProductHint?.itemId ? resolvedProductHint.itemId : null

      if (targetPage === 1) {
        setResolvedProductHint(null)

        // 1) Check if main search bar holds a pasted Shopee product/shop/short link
        if (looksLikeShopeeLink(effectiveKeyword)) {
          setResolvingLink(true)
          const resolved = await api
            .resolveShopeeAffiliateInput({
              input: effectiveKeyword,
              appId: cleanId,
              secret: cleanSecret,
            })
            .finally(() => setResolvingLink(false))

          if (resolved.kind === "shop" && resolved.shopId) {
            effectiveShopId = resolved.shopId
            setActiveShop({
              shopId: resolved.shopId,
              shopName: resolved.shopName || undefined,
              username: resolved.username || undefined,
            })
            setShopIdFilter(String(resolved.shopId))
            setKeyword("")
            effectiveKeyword = ""
            effectiveItemId = null
          } else if (resolved.kind === "product" && resolved.itemId && resolved.shopId) {
            effectiveItemId = resolved.itemId
            effectiveShopId = null
            setActiveShop(null)
            setShopIdFilter("")
            setResolvedProductHint({
              shopId: resolved.shopId,
              itemId: resolved.itemId,
              resolvedUrl: resolved.resolvedUrl,
            })
            effectiveKeyword = ""
          } else if (resolved.kind === "shop_username") {
            if (resolved.shopCandidates && resolved.shopCandidates.length > 0) {
              setShopCandidates(resolved.shopCandidates)
              setNodes([])
              return
            }
            setSearchError(
              `Shopee web đang chặn bóc ID từ link shop "@${resolved.username || ""}". Hãy sang tab "🏪 Tìm Theo Shop" gõ tên Shop, hoặc dán 1 link sản phẩm bất kỳ của shop đó để app tự rút Shop ID.`
            )
            return
          } else {
            setSearchError(
              "Không bóc tách được Shop ID hay Sản phẩm từ link vừa dán. Hãy dán đúng link sản phẩm, link shop hoặc link rút gọn Shopee."
            )
            return
          }
        } else {
          // 2) Check Shop Link / Shop ID filter box
          const trimmedShopBox = shopIdFilter.trim()
          if (!trimmedShopBox) {
            effectiveShopId = null
            setActiveShop(null)
          } else if (isPureNumericId(trimmedShopBox)) {
            const parsedId = parseInt(trimmedShopBox, 10)
            effectiveShopId = parsedId
            setActiveShop((prev) =>
              prev?.shopId === parsedId ? prev : { shopId: parsedId }
            )
          } else {
            setResolvingLink(true)
            const resolved = await api
              .resolveShopeeAffiliateInput({
                input: trimmedShopBox,
                appId: cleanId,
                secret: cleanSecret,
              })
              .finally(() => setResolvingLink(false))

            if (resolved.shopId) {
              effectiveShopId = resolved.shopId
              setActiveShop({
                shopId: resolved.shopId,
                shopName: resolved.shopName || undefined,
                username: resolved.username || undefined,
              })
              setShopIdFilter(String(resolved.shopId))
            } else if (resolved.shopCandidates && resolved.shopCandidates.length > 0) {
              setShopCandidates(resolved.shopCandidates)
              return
            } else {
              setSearchError(
                resolved.username
                  ? `Không giải mã được link shop "@${resolved.username}" do Shopee chặn web WAF. Mẹo: dán link 1 sản phẩm bất kỳ của shop đó vào ô Shop hoặc tìm theo tên ở tab "🏪 Tìm Theo Shop".`
                  : "Không trích xuất được Shop ID từ đường dẫn bạn nhập."
              )
              return
            }
          }
        }
      }

      await executeProductQuery({
        targetPage,
        appIdOverride: cleanId,
        secretOverride: cleanSecret,
        keywordOverride: effectiveKeyword,
        shopIdOverride: effectiveShopId,
        itemIdOverride: effectiveItemId,
        listTypeOverride: overrideListType !== undefined ? parseInt(overrideListType, 10) : undefined,
        sortTypeOverride: overrideSortType !== undefined ? parseInt(overrideSortType, 10) : undefined,
      })
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "Lỗi truy vấn Shopee Affiliate API.")
      setSearchError(msg)
      if (
        msg.toLowerCase().includes("app id") ||
        msg.toLowerCase().includes("signature") ||
        msg.includes("10020")
      ) {
        setShowApiConfig(true)
      }
    } finally {
      setResolvingLink(false)
      setLoading(false)
    }
  }

  const runShopSearch = async (targetPage = 1) => {
    setLoading(true)
    setSearchError("")
    if (targetPage === 1) {
      setShopCandidates([])
    }
    const cleanId = appId.trim() || undefined
    const cleanSecret = secret.trim() || undefined
    const trimmed = shopKeyword.trim()

    try {
      if (targetPage === 1 && (looksLikeShopeeLink(trimmed) || isPureNumericId(trimmed))) {
        setResolvingLink(true)
        const resolved = await api
          .resolveShopeeAffiliateInput({
            input: trimmed,
            appId: cleanId,
            secret: cleanSecret,
          })
          .finally(() => setResolvingLink(false))

        if (resolved.shopId) {
          await openShopProducts(resolved.shopId, resolved.shopName, resolved.username)
          return
        }
        if (resolved.shopCandidates && resolved.shopCandidates.length > 0) {
          setShopNodes(resolved.shopCandidates)
          setShopHasNextPage(false)
          setShopPage(1)
          return
        }
        if (resolved.kind === "shop_username" && resolved.username) {
          const fallbackShop = await api.searchShopeeAffiliateShops({
            appId: cleanId,
            secret: cleanSecret,
            keyword: resolved.username.replace(/[._-]+/g, " ").trim(),
            shopType: shopTypeFilter !== "all" ? [parseInt(shopTypeFilter, 10)] : undefined,
            isKeySeller: shopIsKeySeller || undefined,
            sortType: parseInt(shopSortType, 10),
            page: 1,
            limit: parseInt(pageSize, 10) || 24,
          })
          setShopNodes(Array.isArray(fallbackShop.nodes) ? fallbackShop.nodes : [])
          setShopHasNextPage(Boolean(fallbackShop.pageInfo?.hasNextPage))
          setShopPage(1)
          if (!fallbackShop.nodes?.length) {
            setSearchError(
              `Không giải mã được ID cho "@${resolved.username}". Mẹo chắc chắn 100%: dán link 1 sản phẩm bất kỳ của shop đó (hoặc link rút gọn của SP) vào đây.`
            )
          }
          return
        }
      }

      const res = await api.searchShopeeAffiliateShops({
        appId: cleanId,
        secret: cleanSecret,
        keyword: trimmed || undefined,
        shopType: shopTypeFilter !== "all" ? [parseInt(shopTypeFilter, 10)] : undefined,
        isKeySeller: shopIsKeySeller || undefined,
        sortType: parseInt(shopSortType, 10),
        page: targetPage,
        limit: parseInt(pageSize, 10) || 24,
      })
      setShopNodes(Array.isArray(res.nodes) ? res.nodes : [])
      setShopHasNextPage(Boolean(res.pageInfo?.hasNextPage))
      setShopPage(targetPage)
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "Lỗi tìm kiếm Shop qua Shopee Affiliate API.")
      setSearchError(msg)
      if (
        msg.toLowerCase().includes("app id") ||
        msg.toLowerCase().includes("signature") ||
        msg.includes("10020")
      ) {
        setShowApiConfig(true)
      }
    } finally {
      setResolvingLink(false)
      setLoading(false)
    }
  }

  const filteredNodes = useMemo(() => {
    const out = nodes.filter((n) => {
      if (minCommissionPct > 0 && n.commissionRatePct < minCommissionPct) return false
      if (minCommissionVnd > 0 && n.commissionAmount < minCommissionVnd) return false
      if (minSales > 0 && n.sales < minSales) return false
      if (minRating > 0 && n.ratingStar < minRating) return false
      if (priceRange === "lt100" && n.priceMin >= 100_000) return false
      if (priceRange === "100_300" && (n.priceMin < 100_000 || n.priceMin > 300_000)) return false
      if (priceRange === "300_1000" && (n.priceMin < 300_000 || n.priceMin > 1_000_000)) return false
      if (priceRange === "gt1000" && n.priceMin <= 1_000_000) return false
      return true
    })
    if (localSort === "commission_vnd") {
      return [...out].sort((a, b) => b.commissionAmount - a.commissionAmount)
    }
    if (localSort === "seller_rate") {
      return [...out].sort((a, b) => b.sellerCommissionRatePct - a.sellerCommissionRatePct)
    }
    if (localSort === "discount") {
      return [...out].sort((a, b) => b.priceDiscountRate - a.priceDiscountRate)
    }
    if (localSort === "rating") {
      return [...out].sort((a, b) => b.ratingStar - a.ratingStar)
    }
    return out
  }, [nodes, minCommissionPct, minCommissionVnd, minSales, minRating, priceRange, localSort])

  const selectedNodes = useMemo(
    () => nodes.filter((n) => selectedIds.includes(n.itemId)),
    [nodes, selectedIds]
  )

  const toggleSelect = (itemId: number) => {
    setSelectedIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    )
  }

  const selectTopN = (n: number) => {
    const ids = filteredNodes.slice(0, n).map((item) => item.itemId)
    setSelectedIds(ids)
  }

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredNodes.map((n) => n.itemId)
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id))
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)))
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])))
    }
  }

  const copyLinkWithFeedback = (
    link: string | undefined,
    id: number,
    setter: React.Dispatch<React.SetStateAction<number | null>>
  ) => {
    if (!link) return
    navigator.clipboard?.writeText(link).catch(() => {})
    setter(id)
    setTimeout(() => setter((prev) => (prev === id ? null : prev)), 1500)
  }

  const copyAffiliateLink = (node: AffiliateProductNode) =>
    copyLinkWithFeedback(node.offerLink || node.productUrl, node.itemId, setCopiedId)

  const copyShopAffiliateLink = (shop: AffiliateShopNode) =>
    copyLinkWithFeedback(shop.offerLink || shop.originalLink, shop.shopId, setCopiedShopId)

  const handleBatchImportToStudio = async () => {
    if (selectedNodes.length === 0 || importing) return
    setImporting(true)
    cancelImportRef.current = false
    const total = selectedNodes.length
    setImportProgress({ done: 0, total, currentTitle: selectedNodes[0]?.productName || "", fallbackCount: 0 })

    const results: Array<ImportedShopeeProduct | null> = new Array(total).fill(null)
    let cursor = 0
    let doneCount = 0
    let fallbackCount = 0

    const worker = async () => {
      while (true) {
        if (cancelImportRef.current) return
        const idx = cursor++
        if (idx >= total) return
        const item = selectedNodes[idx]
        const targetUrl =
          item.shopId > 0 && item.itemId > 0
            ? `https://shopee.vn/product/${item.shopId}/${item.itemId}`
            : item.productUrl || item.offerLink
        setImportProgress((prev) => ({
          ...prev,
          currentTitle: item.productName,
        }))

        try {
          const res = await api.extractShopee(targetUrl)
          if (res?.ok) {
            const { cleanUrls, primaryImg, selectedImgsList } = selectSmartShopeeImages(
              res.images || [],
              item.imageUrl
            )
            results[idx] = {
              url: targetUrl,
              title: res.title || item.productName,
              price: res.price || formatVnd(item.priceMin),
              cleanUrls,
              primaryImg,
              selectedImgsList,
              description: res.description || "",
              attributes: res.attributes || [],
              specs_text: res.specs_text || "",
              affiliateLink: item.offerLink || targetUrl,
              commissionRate: item.commissionRatePct,
              estimatedCommission: item.commissionAmount,
              salesCount: item.sales,
            }
          } else {
            throw new Error("empty extract")
          }
        } catch {
          fallbackCount++
          const { cleanUrls, primaryImg, selectedImgsList } = selectSmartShopeeImages(
            item.imageUrl ? [item.imageUrl] : []
          )
          results[idx] = {
            url: targetUrl,
            title: item.productName,
            price: formatVnd(item.priceMin),
            cleanUrls,
            primaryImg,
            selectedImgsList,
            description: "",
            attributes: [],
            specs_text: "",
            affiliateLink: item.offerLink || targetUrl,
            commissionRate: item.commissionRatePct,
            estimatedCommission: item.commissionAmount,
            salesCount: item.sales,
          }
        } finally {
          doneCount++
          setImportProgress({
            done: doneCount,
            total,
            currentTitle: item.productName,
            fallbackCount,
          })
        }
      }
    }

    // Bounded concurrency = 2 to protect Shopee crawl reliability while staying fast
    await Promise.all([worker(), worker()])

    const readyItems = results.filter((x): x is ImportedShopeeProduct => x !== null)
    if (!cancelImportRef.current && readyItems.length > 0) {
      await onImportProducts(readyItems, videoCountPerProduct)
      setSelectedIds([])
    }
    setImporting(false)
  }

  return (
    <div className="flex flex-col gap-4 pb-24">
      {/* 1. API Configuration Drawer */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden">
        <button
          type="button"
          onClick={() => setShowApiConfig((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between bg-slate-50/70 hover:bg-slate-100/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
              <KeyRound className="h-4 w-4" />
            </div>
            <div className="text-left">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                <span>Cấu hình Shopee Affiliate Open API</span>
                {apiStatus.type === "ok" && (
                  <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] hover:bg-emerald-50">
                    ✓ Đã sẵn sàng
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Lấy App ID &amp; Secret tại{" "}
                <span className="font-semibold text-orange-600">affiliate.shopee.vn/open_api/home</span>
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            {showApiConfig ? "Thu gọn" : "Mở cài đặt"}
          </span>
        </button>

        {showApiConfig && (
          <div className="p-4 border-t border-slate-100 flex flex-col gap-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  App ID (Credential)
                </label>
                <Input
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  placeholder="VD: 17309820012"
                  className="h-9 text-xs font-mono"
                />
              </div>
              <div className="md:col-span-5">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Secret Key
                </label>
                <div className="relative">
                  <Input
                    type={showSecret ? "text" : "password"}
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder="Nhập Secret Key của bạn..."
                    className="h-9 text-xs font-mono pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title={showSecret ? "Ẩn Secret" : "Hiện Secret"}
                  >
                    {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <div className="md:col-span-3 flex gap-2">
                <Button
                  type="button"
                  onClick={() => void handleSaveAndTestApi()}
                  disabled={testingApi}
                  className="w-full h-9 text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white rounded-xl cursor-pointer"
                >
                  {testingApi ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                  Lưu &amp; Kiểm Tra API
                </Button>
              </div>
            </div>

            {apiStatus.message && (
              <div
                className={`text-xs rounded-xl px-3 py-2 border flex items-center gap-2 ${
                  apiStatus.type === "error"
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : apiStatus.type === "ok"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-slate-50 text-slate-600 border-slate-200"
                }`}
              >
                {apiStatus.type === "error" ? (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                )}
                <span>{apiStatus.message}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Search & Optimization Filter Panel */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs flex flex-col gap-3">
        {/* Search Mode Switcher & Link Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => setSearchMode("product")}
              className={`h-7 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                searchMode === "product"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Package className="h-3.5 w-3.5 text-orange-600" />
              <span>Tìm Sản Phẩm</span>
            </button>
            <button
              type="button"
              onClick={() => setSearchMode("shop")}
              className={`h-7 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                searchMode === "shop"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Store className="h-3.5 w-3.5 text-orange-600" />
              <span>Tìm Theo Shop</span>
            </button>
          </div>

          <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5 text-orange-500 shrink-0" />
            <span>
              Hỗ trợ dán <strong>link Shop</strong>, <strong>link Sản phẩm</strong> &amp;{" "}
              <strong>link rút gọn</strong> (s.shopee.vn, vn.shp.ee, shp.ee)
            </span>
          </span>
        </div>

        {searchMode === "shop" ? (
          /* Shop Search Mode (shopOfferV2) */
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
              <div className="lg:col-span-5">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Tên Shop / Link Shop / Link Rút Gọn / Link 1 SP của Shop:
                </label>
                <div className="relative">
                  <Store className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={shopKeyword}
                    onChange={(e) => setShopKeyword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void runShopSearch(1)}
                    placeholder="VD: Coolmate, https://shopee.vn/ten_shop hoặc https://s.shopee.vn/..."
                    className="h-9 pl-8 text-xs"
                  />
                </div>
              </div>

              <div className="lg:col-span-3">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Loại Shop:
                </label>
                <Select value={shopTypeFilter} onValueChange={(v: any) => setShopTypeFilter(v)}>
                  <SelectTrigger className="h-9 text-xs font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SHOP_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="lg:col-span-2">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Sắp xếp Shop:
                </label>
                <Select value={shopSortType} onValueChange={setShopSortType}>
                  <SelectTrigger className="h-9 text-xs font-semibold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SHOP_SORT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="lg:col-span-2">
                <Button
                  type="button"
                  onClick={() => void runShopSearch(1)}
                  disabled={loading}
                  className="w-full h-9 text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white rounded-xl cursor-pointer gap-1.5"
                >
                  {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                  {resolvingLink ? "Giải mã link..." : "Tìm Shop"}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setShopIsKeySeller((v) => !v)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 transition cursor-pointer ${
                  shopIsKeySeller
                    ? "bg-amber-500 text-white border-amber-500 shadow-2xs"
                    : "bg-amber-50/70 text-amber-800 border-amber-200 hover:bg-amber-100"
                }`}
              >
                <Star className="h-3 w-3" />
                <span>Chỉ lấy Key Seller (Shop chủ lực)</span>
              </button>
              <span className="text-[11px] text-slate-500">
                Dán link shop hoặc link rút gọn vào ô trên sẽ tự động kéo toàn bộ SP Affiliate của shop đó.
              </span>
            </div>
          </div>
        ) : (
          /* Product Search Mode (productOfferV2) */
          <>
            {/* Active Shop Filter Banner */}
            {activeShop && (
              <div className="rounded-xl bg-orange-50/80 border border-orange-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-orange-950">
                  <Store className="h-4 w-4 text-orange-600 shrink-0" />
                  <span>
                    Đang xem sản phẩm của Shop:{" "}
                    <strong>{activeShop.shopName || activeShop.username || `Shop #${activeShop.shopId}`}</strong>{" "}
                    <span className="font-mono text-[11px] text-orange-700">(#{activeShop.shopId})</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearShopFilter}
                  className="text-[11px] font-bold text-orange-700 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" /> Bỏ lọc Shop
                </button>
              </div>
            )}

            {/* Tier 1: Direct API Search & Sort */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
              <div className="lg:col-span-4">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Từ khóa / Link SP / Link Shop / Link rút gọn:
                </label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void runSearch(1)}
                    placeholder="Từ khoá hoặc dán s.shopee.vn / vn.shp.ee / shopee.vn..."
                    className="h-9 pl-8 text-xs"
                  />
                </div>
              </div>

              <div className="lg:col-span-3">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Ngành hàng / Ngách Shopee:
                </label>
                <Select value={selectedCat} onValueChange={setSelectedCat}>
                  <SelectTrigger className="h-9 text-xs font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {SHOPEE_CATEGORIES.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id} className="text-xs">
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="lg:col-span-3">
                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                  Sắp xếp từ Shopee API:
                </label>
                <Select value={sortType} onValueChange={setSortType}>
                  <SelectTrigger className="h-9 text-xs font-semibold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SORT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="lg:col-span-2">
                <Button
                  type="button"
                  onClick={() => void runSearch(1)}
                  disabled={loading}
                  className="w-full h-9 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl cursor-pointer gap-1.5"
                >
                  {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                  {resolvingLink ? "Giải mã link..." : "Tìm Kiếm"}
                </Button>
              </div>
            </div>

            {/* Tier 1 Secondary Flags & IDs */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAMSOffer((v) => !v)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 transition cursor-pointer ${
                  isAMSOffer
                    ? "bg-orange-600 text-white border-orange-600 shadow-2xs"
                    : "bg-orange-50/70 text-orange-700 border-orange-200 hover:bg-orange-100"
                }`}
              >
                <Flame className="h-3 w-3" />
                <span>Hoa hồng thưởng Shop (AMS Xtra)</span>
              </button>

              <button
                type="button"
                onClick={() => setIsKeySeller((v) => !v)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 transition cursor-pointer ${
                  isKeySeller
                    ? "bg-amber-500 text-white border-amber-500 shadow-2xs"
                    : "bg-amber-50/70 text-amber-800 border-amber-200 hover:bg-amber-100"
                }`}
              >
                <Star className="h-3 w-3" />
                <span>Key Seller (Shop uy tín)</span>
              </button>

              <Select value={listType} onValueChange={setListType}>
                <SelectTrigger className="h-7 w-auto text-[11px] font-semibold px-2.5 rounded-lg bg-slate-50 border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0" className="text-xs">Nguồn: Tất cả SP</SelectItem>
                  <SelectItem value="2" className="text-xs">Nguồn: Top Hiệu suất cao</SelectItem>
                </SelectContent>
              </Select>

              <Input
                value={customCatId}
                onChange={(e) => setCustomCatId(e.target.value.replace(/\D/g, ""))}
                placeholder="Cat ID tùy chỉnh..."
                className="h-7 w-32 text-[11px] font-mono"
                title="Nhập mã danh mục Shopee tùy chỉnh nếu muốn lọc sâu"
              />

              <Input
                value={shopIdFilter}
                onChange={(e) => {
                  const val = e.target.value
                  setShopIdFilter(val)
                  if (!val.trim()) setActiveShop(null)
                }}
                onKeyDown={(e) => e.key === "Enter" && void runSearch(1)}
                placeholder="Link Shop / Rút gọn / Shop ID..."
                className="h-7 w-52 text-[11px]"
                title="Dán link shop (shopee.vn/ten_shop), link rút gọn (s.shopee.vn/...) hoặc Shop ID số"
              />

              <Select value={pageSize} onValueChange={setPageSize}>
                <SelectTrigger className="h-7 w-auto text-[11px] font-semibold px-2.5 rounded-lg bg-slate-50 border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="20" className="text-xs">20 SP / trang</SelectItem>
                  <SelectItem value="30" className="text-xs">30 SP / trang</SelectItem>
                  <SelectItem value="50" className="text-xs">50 SP / trang (Tối đa)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </>
        )}

        {/* Tier 2: Instant Client-Side Affiliate Profit Filters */}
        {searchMode === "product" && (
        <div className="pt-2.5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">% HH Tối thiểu</span>
            <Select value={String(minCommissionPct)} onValueChange={(v) => setMinCommissionPct(Number(v))}>
              <SelectTrigger className="h-7 text-[11px] font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0" className="text-xs">Tất cả % HH</SelectItem>
                <SelectItem value="5" className="text-xs">&gt;= 5%</SelectItem>
                <SelectItem value="10" className="text-xs">&gt;= 10%</SelectItem>
                <SelectItem value="15" className="text-xs">&gt;= 15%</SelectItem>
                <SelectItem value="20" className="text-xs">&gt;= 20%</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Tiền HH / Đơn</span>
            <Select value={String(minCommissionVnd)} onValueChange={(v) => setMinCommissionVnd(Number(v))}>
              <SelectTrigger className="h-7 text-[11px] font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0" className="text-xs">Tất cả mức tiền</SelectItem>
                <SelectItem value="10000" className="text-xs">&gt;= 10.000đ / đơn</SelectItem>
                <SelectItem value="20000" className="text-xs">&gt;= 20.000đ / đơn</SelectItem>
                <SelectItem value="50000" className="text-xs">&gt;= 50.000đ / đơn</SelectItem>
                <SelectItem value="100000" className="text-xs">&gt;= 100.000đ / đơn</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Đã bán tối thiểu</span>
            <Select value={String(minSales)} onValueChange={(v) => setMinSales(Number(v))}>
              <SelectTrigger className="h-7 text-[11px] font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0" className="text-xs">Tất cả lượt bán</SelectItem>
                <SelectItem value="100" className="text-xs">&gt;= 100 đã bán</SelectItem>
                <SelectItem value="500" className="text-xs">&gt;= 500 đã bán</SelectItem>
                <SelectItem value="1000" className="text-xs">&gt;= 1.000 đã bán</SelectItem>
                <SelectItem value="5000" className="text-xs">&gt;= 5.000 đã bán</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Khoảng giá bán</span>
            <Select value={priceRange} onValueChange={(v: any) => setPriceRange(v)}>
              <SelectTrigger className="h-7 text-[11px] font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Mọi mức giá</SelectItem>
                <SelectItem value="lt100" className="text-xs">Dưới 100k</SelectItem>
                <SelectItem value="100_300" className="text-xs">100k – 300k</SelectItem>
                <SelectItem value="300_1000" className="text-xs">300k – 1 triệu</SelectItem>
                <SelectItem value="gt1000" className="text-xs">Trên 1 triệu</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Đánh giá tối thiểu</span>
            <Select value={String(minRating)} onValueChange={(v) => setMinRating(Number(v))}>
              <SelectTrigger className="h-7 text-[11px] font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0" className="text-xs">Mọi đánh giá</SelectItem>
                <SelectItem value="4.5" className="text-xs">&gt;= 4.5 ★</SelectItem>
                <SelectItem value="4.8" className="text-xs">&gt;= 4.8 ★</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Xếp lại tức thì</span>
            <Select value={localSort} onValueChange={setLocalSort}>
              <SelectTrigger className="h-7 text-[11px] font-semibold bg-emerald-50/60 border-emerald-200 text-emerald-800">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOCAL_SORT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        )}
      </div>

      {/* Error Box */}
      {searchError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{searchError}</span>
        </div>
      )}

      {/* Auto-Relax Notice */}
      {searchNotice && !searchError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
          <span>{searchNotice}</span>
        </div>
      )}

      {/* Resolved Product Link -> 1-Click View Whole Shop */}
      {resolvedProductHint && searchMode === "product" && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Đã giải mã link sản phẩm <strong>#{resolvedProductHint.itemId}</strong> thuộc{" "}
              <strong>Shop #{resolvedProductHint.shopId}</strong>
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void openShopProducts(resolvedProductHint.shopId)}
            className="h-7 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer gap-1"
          >
            <Store className="h-3.5 w-3.5" />
            Xem toàn bộ SP của Shop #{resolvedProductHint.shopId}
            <ArrowRight className="h-3 w-3" />
          </Button>
        </div>
      )}

      {/* Shop Candidates Picker (when username resolved via Open API fallback) */}
      {shopCandidates.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col gap-2">
          <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
            <Store className="h-4 w-4 text-amber-600" />
            <span>Chọn đúng Shop bạn muốn xem danh sách sản phẩm:</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {shopCandidates.map((cand) => (
              <button
                key={cand.shopId}
                type="button"
                onClick={() => void openShopProducts(cand.shopId, cand.shopName)}
                className="px-3 py-1.5 rounded-xl bg-white border border-amber-200 hover:border-orange-500 hover:bg-orange-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer transition shadow-2xs"
              >
                <Store className="h-3.5 w-3.5 text-orange-600" />
                <span>{cand.shopName || `Shop #${cand.shopId}`}</span>
                <span className="text-[10px] font-mono text-slate-400">#{cand.shopId}</span>
                {cand.commissionRatePct > 0 && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    HH {cand.commissionRatePct}%
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Import Progress Banner */}
      {importing && (
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4 flex flex-col gap-2 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-orange-900">
              <Loader2 className="h-4 w-4 animate-spin text-orange-600" />
              <span>
                Đang quét ảnh &amp; thông số Shopee ({importProgress.done}/{importProgress.total})...
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => { cancelImportRef.current = true }}
              className="h-7 text-[11px] border-orange-300 text-orange-800 hover:bg-orange-100"
            >
              <X className="h-3 w-3 mr-1" /> Dừng quét
            </Button>
          </div>
          <div className="w-full bg-orange-200/70 rounded-full h-2 overflow-hidden">
            <div
              className="bg-orange-600 h-2 transition-all duration-300"
              style={{
                width: `${importProgress.total > 0 ? Math.round((importProgress.done / importProgress.total) * 100) : 0}%`,
              }}
            />
          </div>
          <p className="text-[11px] text-orange-700 truncate">
            Sản phẩm hiện tại: <strong>{importProgress.currentTitle}</strong>
            {importProgress.fallbackCount > 0 && ` • Dùng ảnh API dự phòng: ${importProgress.fallbackCount}`}
          </p>
        </div>
      )}

      {searchMode === "shop" ? (
        /* Shop Search Results (shopOfferV2) */
        <>
          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200/90 rounded-xl px-3.5 py-2.5 shadow-2xs">
            <span className="text-xs text-slate-600">
              Tìm thấy <strong className="text-slate-900">{shopNodes.length}</strong> Shop ở trang {shopPage} — bấm{" "}
              <strong>Xem List SP của Shop</strong> để kéo toàn bộ sản phẩm của shop đó
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || shopPage <= 1}
                onClick={() => void runShopSearch(shopPage - 1)}
                className="h-7 px-2 text-xs cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Trước
              </Button>
              <span className="text-xs font-bold px-2 text-slate-700">Trang {shopPage}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || !shopHasNextPage}
                onClick={() => void runShopSearch(shopPage + 1)}
                className="h-7 px-2 text-xs cursor-pointer"
              >
                Sau <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {loading && shopNodes.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-36 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : shopNodes.length === 0 ? (
            <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-10 text-center flex flex-col items-center gap-2">
              <Store className="h-8 w-8 text-slate-400" />
              <h4 className="text-sm font-bold text-slate-800">
                Nhập tên Shop (VD: Coolmate, Anker) hoặc dán link Shop / link rút gọn rồi bấm Tìm Shop
              </h4>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {shopNodes.map((shop) => {
                const badgeInfo = shop.shopType
                  .map((t) => SHOP_TYPE_BADGE[t])
                  .find(Boolean)
                const budgetInfo =
                  typeof shop.remainingBudget === "number"
                    ? BUDGET_LABEL[shop.remainingBudget]
                    : undefined
                return (
                  <div
                    key={shop.shopId}
                    className="bg-white border border-slate-200/90 hover:border-orange-300 rounded-2xl p-3.5 flex flex-col gap-3 shadow-2xs hover:shadow-md transition"
                  >
                    <div className="flex items-start gap-3">
                      <div className="h-14 w-14 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                        {shop.imageUrl ? (
                          <img src={shop.imageUrl} alt={shop.shopName} className="w-full h-full object-cover" />
                        ) : (
                          <Store className="h-6 w-6 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          {badgeInfo && (
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${badgeInfo.className}`}>
                              {badgeInfo.label}
                            </span>
                          )}
                          {budgetInfo && (
                            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${budgetInfo.className}`}>
                              {budgetInfo.label}
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-extrabold text-slate-900 truncate" title={shop.shopName}>
                          {shop.shopName || `Shop #${shop.shopId}`}
                        </h4>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono text-[10px]">ID: {shop.shopId}</span>
                          {shop.ratingStar > 0 && (
                            <span className="font-semibold text-amber-600">★ {shop.ratingStar.toFixed(1)}</span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="inline-block bg-emerald-600 text-white text-xs font-extrabold px-2 py-0.5 rounded-lg">
                          HH {shop.commissionRatePct}%
                        </span>
                        {(shop.sellerCommCoveRatioPct || 0) > 0 && (
                          <span className="block text-[10px] font-semibold text-orange-600 mt-1">
                            Cover {shop.sellerCommCoveRatioPct}% SP
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyShopAffiliateLink(shop)}
                          className="h-7 px-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          title="Copy link Affiliate Shop"
                        >
                          {copiedShopId === shop.shopId ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Link
                        </button>
                        {shop.originalLink && (
                          <a
                            href={shop.originalLink}
                            target="_blank"
                            rel="noreferrer"
                            className="h-7 px-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-orange-50 hover:text-orange-700 text-slate-600 text-[11px] font-semibold inline-flex items-center cursor-pointer"
                            title="Mở trang Shop trên Shopee"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void openShopProducts(shop.shopId, shop.shopName)}
                        className="h-7 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer gap-1"
                      >
                        <span>Xem List SP của Shop</span>
                        <ArrowRight className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : (
      <>
      {/* Results Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200/90 rounded-xl px-3.5 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={toggleSelectAllVisible}
            disabled={filteredNodes.length === 0}
            className="h-7 text-xs font-semibold cursor-pointer"
          >
            {filteredNodes.length > 0 && filteredNodes.every((n) => selectedIds.includes(n.itemId))
              ? "Bỏ chọn trang này"
              : `Chọn tất cả (${filteredNodes.length})`}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => selectTopN(10)}
            disabled={filteredNodes.length === 0}
            className="h-7 text-xs font-semibold border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 cursor-pointer"
          >
            Chọn nhanh Top 10
          </Button>
          {selectedIds.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              className="h-7 text-xs text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              Xoá chọn ({selectedIds.length})
            </Button>
          )}
          <span className="text-xs text-slate-500 ml-1">
            Hiển thị <strong className="text-slate-900">{filteredNodes.length}</strong> / {nodes.length} SP trang {page}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || page <= 1}
            onClick={() => void runSearch(page - 1)}
            className="h-7 px-2 text-xs cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Trước
          </Button>
          <span className="text-xs font-bold px-2 text-slate-700">Trang {page}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || !hasNextPage}
            onClick={() => void runSearch(page + 1)}
            className="h-7 px-2 text-xs cursor-pointer"
          >
            Sau <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Product Grid */}
      {loading && nodes.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : filteredNodes.length === 0 ? (
        <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-8 text-center flex flex-col items-center gap-3">
          <SlidersHorizontal className="h-8 w-8 text-slate-400" />
          <div className="max-w-xl">
            <h4 className="text-sm font-bold text-slate-800">
              {nodes.length === 0
                ? resolvedProductHint
                  ? `Sản phẩm #${resolvedProductHint.itemId} hiện không có Affiliate Offer công khai`
                  : activeShop
                  ? `Shop #${activeShop.shopId} chưa có sản phẩm Affiliate nào khớp điều kiện`
                  : hasSearched
                  ? `Shopee Affiliate API trả về 0 sản phẩm cho ${lastSearchLabel || "truy vấn này"}`
                  : "Nhập từ khóa hoặc dán link Shop / link SP / link rút gọn rồi bấm Tìm Kiếm"
                : "Không có sản phẩm nào khớp bộ lọc hiện tại — hãy nới lỏng % HH hoặc lượt bán"}
            </h4>
            {nodes.length === 0 && hasSearched && !resolvedProductHint && !activeShop && (
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                API tìm kiếm Affiliate khớp khá chặt với cụm từ khóa dài hoặc không dấu (và chỉ hiện SP có bật hoa hồng).
                Thử rút gọn 2–3 từ có dấu hoặc bấm nhanh gợi ý bên dưới:
              </p>
            )}
          </div>

          {nodes.length === 0 && resolvedProductHint && (
            <Button
              type="button"
              size="sm"
              onClick={() => void openShopProducts(resolvedProductHint.shopId)}
              className="h-8 px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer gap-1.5"
            >
              <Store className="h-3.5 w-3.5" />
              Xem các SP Affiliate khác của Shop #{resolvedProductHint.shopId}
            </Button>
          )}

          {nodes.length === 0 && hasSearched && !resolvedProductHint && !activeShop && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {buildKeywordSuggestions(keyword).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => void runSearch(1, undefined, undefined, sug)}
                  className="h-7 px-3 rounded-lg bg-slate-100 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300 border border-slate-200 text-xs font-semibold text-slate-700 transition cursor-pointer"
                >
                  🔍 {sug}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void runSearch(1, undefined, undefined, "", "2", "2")}
                className="h-7 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition cursor-pointer"
              >
                🔥 Xem Top SP Affiliate toàn sàn (không từ khóa)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredNodes.map((item) => {
            const isChecked = selectedIds.includes(item.itemId)
            const inStudio = isAlreadyInStudio(item)
            return (
              <div
                key={item.itemId}
                onClick={() => toggleSelect(item.itemId)}
                className={`group relative bg-white border rounded-2xl p-3 flex flex-col gap-2.5 cursor-pointer transition-all shadow-2xs hover:shadow-md ${
                  isChecked
                    ? "border-orange-500 ring-2 ring-orange-500/25 bg-orange-50/15"
                    : "border-slate-200/90 hover:border-slate-300"
                }`}
              >
                {/* Image + Badges */}
                <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-slate-100 border border-slate-100">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                      Không có ảnh
                    </div>
                  )}

                  {/* Top Left Checkbox */}
                  <div
                    className={`absolute top-2 left-2 h-6 w-6 rounded-lg flex items-center justify-center border shadow-xs transition ${
                      isChecked
                        ? "bg-orange-600 border-orange-600 text-white"
                        : "bg-white/90 border-slate-300 text-transparent"
                    }`}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[3]" />
                  </div>

                  {/* Top Right Commission % Badge */}
                  <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
                    <span className="bg-emerald-600 text-white text-[11px] font-extrabold px-2 py-0.5 rounded-lg shadow">
                      HH {item.commissionRatePct}%
                    </span>
                    {item.sellerCommissionRatePct > 0 && (
                      <span className="bg-orange-600/95 text-white text-[9.5px] font-bold px-1.5 py-0.5 rounded-md shadow">
                        Shop Xtra +{item.sellerCommissionRatePct}%
                      </span>
                    )}
                  </div>

                  {/* Bottom Badges */}
                  <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-1">
                    {item.priceDiscountRate > 0 ? (
                      <span className="bg-rose-600/90 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                        -{item.priceDiscountRate}%
                      </span>
                    ) : <span />}
                    {inStudio && (
                      <span className="bg-indigo-600/95 text-white text-[10px] font-bold px-2 py-0.5 rounded-md shadow">
                        ✓ Đã có trong Studio
                      </span>
                    )}
                  </div>
                </div>

                {/* Title */}
                <h4
                  className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug min-h-[34px]"
                  title={item.productName}
                >
                  {item.productName}
                </h4>

                {/* Price & Commission VND */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="text-sm font-extrabold text-orange-600">
                      {formatVnd(item.priceMin)}
                    </span>
                    {item.priceMax > item.priceMin && (
                      <span className="text-[10px] text-slate-400">
                        đến {formatVnd(item.priceMax)}
                      </span>
                    )}
                  </div>
                  <div className="text-right bg-emerald-50 border border-emerald-200/80 rounded-lg px-2 py-1">
                    <span className="text-[9.5px] text-emerald-700 font-semibold block leading-none">
                      Ước tính/đơn
                    </span>
                    <span className="text-xs font-extrabold text-emerald-700">
                      +{formatVnd(item.commissionAmount)}
                    </span>
                  </div>
                </div>

                {/* Metrics & Shop */}
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  <span className="flex items-center gap-1 font-semibold text-slate-700">
                    <TrendingUp className="h-3 w-3 text-orange-500" />
                    Đã bán {formatCompactCount(item.sales)}
                  </span>
                  {item.ratingStar > 0 && (
                    <span className="flex items-center gap-0.5 font-semibold text-amber-600">
                      ★ {item.ratingStar.toFixed(1)}
                    </span>
                  )}
                </div>

                <div
                  className="flex items-center justify-between gap-1 text-[10.5px] text-slate-500"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => item.shopId > 0 && void openShopProducts(item.shopId, item.shopName)}
                    className="truncate flex items-center gap-1 font-medium hover:text-orange-600 transition cursor-pointer text-left"
                    title={`Xem toàn bộ SP Affiliate của ${item.shopName || `Shop #${item.shopId}`}`}
                  >
                    <Store className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{item.shopName || `Shop #${item.shopId}`}</span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyAffiliateLink(item)}
                      className="h-6 px-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                      title="Copy link Affiliate (offerLink)"
                    >
                      {copiedId === item.itemId ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Link
                    </button>
                    <a
                      href={item.productUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="h-6 px-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-orange-50 hover:text-orange-700 text-slate-600 text-[10px] font-semibold inline-flex items-center cursor-pointer"
                      title="Mở trang sản phẩm Shopee"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      </>
      )}

      {/* Sticky Bottom Batch Import Bar */}
      {selectedIds.length > 0 && !importing && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(780px,92vw)] bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-2xl border border-slate-700 flex flex-wrap items-center justify-between gap-3 animate-in slide-in-from-bottom-4">
          <div className="flex items-center gap-2.5">
            <span className="h-7 px-2.5 rounded-full bg-orange-600 text-white text-xs font-extrabold flex items-center">
              {selectedIds.length} SP đã chọn
            </span>
            <span className="text-xs text-slate-300 hidden sm:inline">
              Sẽ tự động quét ảnh &amp; thông số từng SP rồi đưa vào thẻ Studio
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Select value={String(videoCountPerProduct)} onValueChange={(v) => setVideoCountPerProduct(Number(v))}>
              <SelectTrigger className="h-8 w-auto bg-slate-800 border-slate-700 text-white text-xs font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1" className="text-xs">1 video / SP</SelectItem>
                <SelectItem value="2" className="text-xs">2 video / SP</SelectItem>
                <SelectItem value="3" className="text-xs">3 video / SP</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              onClick={() => void handleBatchImportToStudio()}
              className="h-8 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold cursor-pointer gap-1.5 shadow"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Quét Ảnh &amp; Import {selectedIds.length} SP Vào Studio
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
