"use client"

import React, { useState, useEffect, useMemo } from "react"
import {
  Users2,
  ShieldCheck,
  Plus,
  RotateCw,
  Globe,
  Laptop,
  CheckCircle2,
  XCircle,
  Download,
  Trash2,
  Zap,
  ArrowRightLeft,
  Search,
  KeyRound,
  Wifi,
  ExternalLink,
  SlidersHorizontal,
  Gauge,
  Clock,
  AlertTriangle,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { api, Account, AccountQuota, ProxyItem, ChromeIp, QuotaWindow } from "@/lib/api"

// Helper: Convert 2-letter ISO country code to Emoji Flag
const getCountryFlag = (code?: string) => {
  if (!code || code.length !== 2) return "🇺🇸"
  const upper = code.toUpperCase()
  return String.fromCodePoint(
    127397 + upper.charCodeAt(0),
    127397 + upper.charCodeAt(1)
  )
}

const quotaTone = (usedPercent?: number | null, limitReached?: boolean) => {
  if (limitReached || (usedPercent != null && usedPercent >= 95)) {
    return {
      pill: "bg-rose-50/90 border-rose-200 text-rose-800",
      bar: "bg-rose-500",
      track: "bg-rose-100",
    }
  }
  if (usedPercent != null && usedPercent >= 70) {
    return {
      pill: "bg-amber-50/90 border-amber-200 text-amber-800",
      bar: "bg-amber-500",
      track: "bg-amber-100",
    }
  }
  return {
    pill: "bg-emerald-50/80 border-emerald-200 text-emerald-800",
    bar: "bg-emerald-500",
    track: "bg-emerald-100",
  }
}

function QuotaWindowMeter({ title, win }: { title: string; win: QuotaWindow }) {
  const pct = win.used_percent ?? (win.limit_reached ? 100 : null)
  const tone = quotaTone(pct, win.limit_reached)
  const clamped = pct != null ? Math.max(0, Math.min(100, pct)) : 0
  return (
    <div
      className={`rounded-lg border px-2 py-1.5 min-w-[140px] flex-1 ${tone.pill}`}
      title={win.reset_text || win.label || title}
    >
      <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold leading-tight">
        <span>{title}</span>
        <span className="tabular-nums">
          {win.used_text || (pct != null ? `${pct}%` : win.limit_reached ? "100%" : "—")}
        </span>
      </div>
      {pct != null && (
        <div className={`mt-1 h-1.5 w-full rounded-full overflow-hidden ${tone.track}`}>
          <div
            className={`h-full rounded-full transition-all ${tone.bar}`}
            style={{ width: `${clamped}%` }}
          />
        </div>
      )}
      {win.reset_text && (
        <div className="mt-1 text-[9.5px] opacity-85 truncate leading-tight flex items-center gap-1">
          <Clock className="h-2.5 w-2.5 shrink-0" />
          <span className="truncate">{win.reset_text}</span>
        </div>
      )}
    </div>
  )
}

function AccountQuotaStrip({ quota, lastError }: { quota?: AccountQuota; lastError?: string }) {
  const hasFiveHour = !!(quota?.five_hour && (quota.five_hour.used_percent != null || quota.five_hour.reset_text || quota.five_hour.limit_reached))
  const hasWeekly = !!(quota?.weekly && (quota.weekly.used_percent != null || quota.weekly.reset_text || quota.weekly.limit_reached))
  const hasFallback = !hasFiveHour && !hasWeekly && !!(quota?.used_percent || quota?.limit_reached || quota?.summary)
  const hasAny = hasFiveHour || hasWeekly || hasFallback || !!quota?.plan

  if (!hasAny && !lastError) {
    return (
      <div className="w-full text-[10.5px] text-slate-400 italic flex items-center gap-1.5">
        <Gauge className="h-3 w-3 shrink-0" />
        <span>Chưa kiểm tra hạn mức · Bấm &quot;Check hạn mức&quot; để xem giới hạn 5h &amp; tuần</span>
      </div>
    )
  }

  return (
    <div className="w-full flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-500">
        <div className="flex items-center gap-1.5 flex-wrap">
          {quota?.plan && (
            <Badge
              variant="outline"
              className="text-[9.5px] font-bold px-1.5 py-0 bg-indigo-50 text-indigo-700 border-indigo-200"
            >
              Gói: {quota.plan}
            </Badge>
          )}
          {quota?.limit_reached && (
            <Badge
              variant="outline"
              className="text-[9.5px] font-bold px-1.5 py-0 bg-rose-50 text-rose-700 border-rose-200"
            >
              Đã hết hạn mức
            </Badge>
          )}
        </div>
        {quota?.checked_at ? (
          <span className="font-mono text-[9.5px] text-slate-400">
            Check lúc {new Date(quota.checked_at * 1000).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
          </span>
        ) : null}
      </div>

      {(hasFiveHour || hasWeekly) && (
        <div className="flex flex-wrap gap-2 w-full">
          {hasFiveHour && quota?.five_hour && <QuotaWindowMeter title="Hạn mức 5h" win={quota.five_hour} />}
          {hasWeekly && quota?.weekly && <QuotaWindowMeter title="Hạn mức tuần" win={quota.weekly} />}
        </div>
      )}

      {hasFallback && (
        <div
          className={`rounded-lg border px-2.5 py-1.5 text-[10.5px] font-medium flex items-center justify-between gap-2 ${
            quota?.limit_reached
              ? "bg-rose-50 border-rose-200 text-rose-700"
              : "bg-slate-100/80 border-slate-200 text-slate-700"
          }`}
        >
          <span className="truncate">{quota?.summary || `Đã dùng: ${quota?.used_percent || "100%"}`}</span>
        </div>
      )}

      {lastError && !hasFallback && !quota?.limit_reached && (
        <div className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 flex items-center gap-1.5">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate" title={lastError}>{lastError}</span>
        </div>
      )}
    </div>
  )
}

export const TabAccounts: React.FC = () => {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [proxies, setProxies] = useState<ProxyItem[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [messageTone, setMessageTone] = useState<"info" | "error">("info")
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const [chromeBusy, setChromeBusy] = useState<string | null>(null)
  const [quotaBusyId, setQuotaBusyId] = useState<string | null>(null)
  const [isCheckingAllQuota, setIsCheckingAllQuota] = useState(false)
  const [quotaErrors, setQuotaErrors] = useState<Record<string, string>>({})
  const [ipResults, setIpResults] = useState<Record<string, ChromeIp>>({})

  const chromeAction = async (accountId: string, action: "open" | "urban" | "ip" | "close" | "proxy" | "network-urban") => {
    if (chromeBusy) return
    setChromeBusy(accountId)
    setIpResults(results => { const next = { ...results }; delete next[accountId]; return next })
    try {
      if (action === "ip") {
        const result = await api.checkChromeIp(accountId)
        setIpResults(results => ({ ...results, [accountId]: result }))
        showToast(`IP Chrome: ${result.ip} · ${result.country_code}${result.country_code === "US" ? " (Mỹ)" : " — chưa phải IP Mỹ"}`)
      } else {
        if (action === "proxy" || action === "network-urban") {
          await api.setAccountNetwork(accountId, action === "network-urban" ? "urban" : "proxy")
          await loadAll()
          showToast("Đã đổi chế độ kết nối. Mở lại Chrome để sử dụng.")
        } else if (action === "close") {
          await api.closeAccountChrome(accountId)
          showToast("Đã đóng Chrome của tài khoản; profile và tiện ích vẫn được lưu.")
        } else {
          await api.openAccountChrome(accountId, action === "urban")
          showToast(action === "urban" ? "Cài Urban từ Chrome Web Store, ghim tiện ích và chọn United States. Chrome này được giữ mở để bạn cài đặt." : "Đã hiện Chrome của tài khoản. Chrome được giữ chạy đến khi bạn đóng hoặc thoát tool.")
        }
      }
    } catch (error: any) { showToast(`Lỗi Chrome: ${error.message || error}`) }
    finally { setChromeBusy(null) }
  }

  // Account Selection State (for batch actions)
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([])

  // Search & Filter State for Proxies
  const [proxySearchQuery, setProxySearchQuery] = useState("")
  const [proxyFilter, setProxyFilter] = useState<"all" | "live" | "die" | "untested">("all")

  // Quick Proxy Import Modal State
  const [isProxyModalOpen, setIsProxyModalOpen] = useState(false)
  const [proxyListText, setProxyListText] = useState("")
  const [autoAssign, setAutoAssign] = useState(true)

  // Proxy Checking State
  const [testingProxyId, setTestingProxyId] = useState<string | null>(null)
  const [isCheckingAllProxies, setIsCheckingAllProxies] = useState(false)
  const [checkAllProgress, setCheckAllProgress] = useState("")

  // Delete Confirmation Modals State
  const [accountToDelete, setAccountToDelete] = useState<{ id: string; name: string } | null>(null)
  const [isBatchDeleteModalOpen, setIsBatchDeleteModalOpen] = useState(false)
  const [proxyToDelete, setProxyToDelete] = useState<string | null>(null)
  const [isClearProxiesModalOpen, setIsClearProxiesModalOpen] = useState(false)

  const loadAll = async () => {
    setIsLoading(true)
    try {
      const [accs, prxs] = await Promise.all([api.getAccounts(), api.getProxies()])
      setAccounts(accs)
      setProxies(prxs)
    } catch (err: any) {
      console.error(err)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  const showToast = (msg: string, tone: "info" | "error" = "info", durationMs = tone === "error" ? 10000 : 5000) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
    setMessage(msg)
    setMessageTone(tone)
    if (durationMs > 0) {
      toastTimerRef.current = setTimeout(() => {
        setMessage("")
        toastTimerRef.current = null
      }, durationMs)
    }
  }

  // Account Selection
  const isAllSelected = accounts.length > 0 && selectedAccountIds.length === accounts.length

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedAccountIds([])
    } else {
      setSelectedAccountIds(accounts.map((a) => a.id))
    }
  }

  const handleToggleSelectAccount = (id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  // Count parsed proxies in modal textarea
  const parsedProxyCount = useMemo(() => {
    if (!proxyListText.trim()) return 0
    return proxyListText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 5 && (l.includes(":") || l.includes("@"))).length
  }, [proxyListText])

  // Handle Quick Proxy Import
  const handleSaveProxies = async () => {
    if (!proxyListText.trim()) return
    setIsLoading(true)
    try {
      await api.importProxies(proxyListText, autoAssign, true)
      showToast("Đã nạp danh sách proxy thành công! Đang tự động kiểm tra...")
      setIsProxyModalOpen(false)
      setProxyListText("")
      await loadAll()
      handleCheckAllProxies()
    } catch (err: any) {
      showToast(`Lỗi lưu proxy: ${err.message}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Handle Single Proxy Check
  const handleCheckProxy = async (prx: ProxyItem) => {
    setTestingProxyId(prx.id)
    try {
      const res = await api.checkProxy(prx.raw)
      await loadAll()
      if (res.ok) {
        showToast(`Proxy ${prx.host}:${prx.port} Live: IP ${res.ip} (${res.country}) - ${res.latency_ms}ms`)
      } else {
        showToast(`Proxy ${prx.host}:${prx.port} không thể kết nối hoặc bị timeout.`)
      }
    } catch (err: any) {
      showToast(`Lỗi kiểm tra proxy: ${err.message}`)
    } finally {
      setTestingProxyId(null)
    }
  }

  // Handle Batch Check All Proxies
  const handleCheckAllProxies = async () => {
    if (proxies.length === 0) return
    setIsCheckingAllProxies(true)
    setCheckAllProgress(`Đang check 0/${proxies.length}...`)
    try {
      const res = await api.checkAllProxies()
      if (res.proxies) {
        setProxies(res.proxies)
      }
      const liveCount = (res.results || []).filter((r: any) => r.ok).length
      showToast(`Đã kiểm tra xong: ${liveCount}/${proxies.length} proxy Live kết nối ổn định!`)
      await loadAll()
    } catch (err: any) {
      let done = 0
      for (const p of proxies) {
        try {
          await api.checkProxy(p.raw)
        } catch (_) {}
        done++
        setCheckAllProgress(`Đang check ${done}/${proxies.length}...`)
      }
      await loadAll()
      showToast("Đã hoàn tất kiểm tra danh sách proxy!")
    } finally {
      setIsCheckingAllProxies(false)
      setCheckAllProgress("")
    }
  }

  // Handle Single Proxy Delete
  const executeDeleteProxy = async () => {
    if (!proxyToDelete) return
    try {
      await api.deleteProxy(proxyToDelete)
      showToast("Đã xoá proxy thành công.")
      setProxyToDelete(null)
      await loadAll()
    } catch (err: any) {
      showToast(`Lỗi xoá proxy: ${err.message}`)
    }
  }

  // Handle Clear All Proxies
  const executeClearProxies = async () => {
    try {
      await api.clearAllProxies()
      showToast("Đã xoá toàn bộ danh sách proxy.")
      setIsClearProxiesModalOpen(false)
      await loadAll()
    } catch (err: any) {
      showToast(`Lỗi xoá proxy: ${err.message}`)
    }
  }

  // Handle Chrome Login
  const handleChromeLogin = async (accountId?: string) => {
    let targetProxyLabel = ""
    if (accountId) {
      const acc = accounts.find((a) => a.id === accountId)
      if (acc?.proxy && acc.proxy !== "direct") {
        targetProxyLabel = acc.proxy_label || acc.proxy_id || acc.proxy
      }
    } else if (proxies.length > 0) {
      const nextIdx = accounts.length % proxies.length
      const p = proxies[nextIdx]
      targetProxyLabel = p ? `${getCountryFlag(p.country_code)} ${p.host}:${p.port}` : ""
    }

    if (targetProxyLabel) {
      showToast(`Mở Chrome đăng nhập qua Proxy: ${targetProxyLabel}...`)
    } else {
      showToast("Đang mở Chrome để đăng nhập Muse.ai...")
    }

    try {
      await api.browserLogin(accountId)
      showToast("Đang mở Chrome. Khi bạn đăng nhập xong, phiên sẽ tự lưu vào hệ thống!")
      setTimeout(loadAll, 6000)
    } catch (err: any) {
      showToast(`Lỗi mở Chrome: ${err.message}`)
    }
  }

  // Handle Single Account Proxy Change
  const handleAccountProxyChange = async (accountId: string, proxyValue: string) => {
    try {
      await api.setAccountProxy(accountId, proxyValue)
      const acc = accounts.find((a) => a.id === accountId)
      showToast(`Đã đổi proxy cho ${acc?.name || "tài khoản"}`)
      await loadAll()
    } catch (err: any) {
      showToast(`Lỗi đổi proxy: ${err.message}`)
    }
  }

  // Handle Batch Assign Proxy to Selected Accounts
  const handleBatchAssignProxy = async (proxyVal: string) => {
    if (selectedAccountIds.length === 0) return
    setIsLoading(true)
    try {
      if (proxyVal === "round-robin") {
        for (let i = 0; i < selectedAccountIds.length; i++) {
          const aid = selectedAccountIds[i]
          const prx = proxies[i % proxies.length]
          if (prx) {
            await api.setAccountProxy(aid, prx.id)
          }
        }
        showToast(`Đã xoay vòng chia đều proxy cho ${selectedAccountIds.length} nick!`)
      } else {
        for (const aid of selectedAccountIds) {
          await api.setAccountProxy(aid, proxyVal)
        }
        showToast(`Đã gán proxy cho ${selectedAccountIds.length} nick thành công!`)
      }
      setSelectedAccountIds([])
      await loadAll()
    } catch (err: any) {
      showToast(`Lỗi gán proxy: ${err.message}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Handle Single Account Delete
  const executeDeleteAccount = async () => {
    if (!accountToDelete) return
    try {
      await api.deleteAccount(accountToDelete.id)
      showToast(`Đã xoá tài khoản "${accountToDelete.name}" thành công!`)
      setSelectedAccountIds((prev) => prev.filter((x) => x !== accountToDelete.id))
      setAccountToDelete(null)
      await loadAll()
    } catch (err: any) {
      showToast(`Lỗi xoá tài khoản: ${err.message}`)
    }
  }

  // Handle Batch Delete Accounts
  const executeBatchDeleteAccounts = async () => {
    if (selectedAccountIds.length === 0) return
    setIsLoading(true)
    try {
      await api.batchDeleteAccounts(selectedAccountIds)
      showToast(`Đã xoá ${selectedAccountIds.length} tài khoản thành công!`)
      setSelectedAccountIds([])
      setIsBatchDeleteModalOpen(false)
      await loadAll()
    } catch (err: any) {
      for (const id of selectedAccountIds) {
        try {
          await api.deleteAccount(id)
        } catch (_) {}
      }
      setSelectedAccountIds([])
      setIsBatchDeleteModalOpen(false)
      await loadAll()
    } finally {
      setIsLoading(false)
    }
  }

  // Handle Batch Renew Cookies
  const handleBatchRenewAccounts = async () => {
    showToast(`Đang kiểm tra cookie tài khoản...`)
    try {
      await api.renewAllAccounts()
      showToast("Đã kiểm tra xong phiên đăng nhập của các tài khoản.")
      await loadAll()
    } catch (err: any) {
      showToast(`Lỗi kiểm tra: ${err.message}`)
    }
  }

  const handleCheckAccountQuota = async (acc: Account) => {
    if (quotaBusyId || isCheckingAllQuota || chromeBusy) return
    setQuotaBusyId(acc.id)
    setQuotaErrors((prev) => {
      const next = { ...prev }
      delete next[acc.id]
      return next
    })
    showToast(`Đang mở Chrome & đọc Muse.ai cho "${acc.name}" (có thể mất 10–30s qua proxy)...`, "info", 0)
    try {
      const res = await api.checkAccountQuota(acc.id)
      const q = res.quota
      const parts: string[] = []
      if (q?.five_hour?.used_percent != null) parts.push(`5h: ${q.five_hour.used_percent}%`)
      if (q?.weekly?.used_percent != null) parts.push(`Tuần: ${q.weekly.used_percent}%`)
      if (!parts.length && q?.used_percent) parts.push(`Đã dùng: ${q.used_percent}`)
      showToast(
        parts.length
          ? `Hạn mức "${acc.name}": ${parts.join(" · ")}`
          : `Đã cập nhật hạn mức cho "${acc.name}".`,
        "info",
        6000
      )
    } catch (err: any) {
      const errMsg = typeof err === "string" ? err : err?.message || String(err)
      setQuotaErrors((prev) => ({ ...prev, [acc.id]: errMsg }))
      showToast(`Lỗi check hạn mức "${acc.name}": ${errMsg}`, "error", 12000)
    } finally {
      await loadAll().catch(() => {})
      setQuotaBusyId(null)
    }
  }

  const handleBatchCheckQuota = async (onlySelected = false) => {
    if (isCheckingAllQuota || quotaBusyId || chromeBusy) return
    const targetIds = onlySelected ? selectedAccountIds : undefined
    setIsCheckingAllQuota(true)
    setQuotaErrors((prev) => {
      if (!targetIds || targetIds.length === 0) return {}
      const next = { ...prev }
      for (const id of targetIds) delete next[id]
      return next
    })
    showToast(
      onlySelected && targetIds?.length
        ? `Đang kiểm tra hạn mức cho ${targetIds.length} nick đã chọn (10–30s/nick)...`
        : "Đang kiểm tra hạn mức tất cả tài khoản (10–30s/nick)...",
      "info",
      0
    )
    try {
      const res = await api.checkAllAccountsQuota(targetIds)
      const errMap: Record<string, string> = {}
      for (const r of res.results || []) {
        if (r && r.ok !== true && r.account_id && r.error) {
          errMap[r.account_id] = r.error
        }
      }
      if (Object.keys(errMap).length > 0) {
        setQuotaErrors((prev) => ({ ...prev, ...errMap }))
      }
      showToast(
        `Đã check hạn mức: ${res.checked}/${res.total} thành công${res.failed > 0 ? ` (${res.failed} lỗi)` : ""}.`,
        res.failed > 0 ? "error" : "info",
        res.failed > 0 ? 12000 : 6000
      )
    } catch (err: any) {
      const errMsg = typeof err === "string" ? err : err?.message || String(err)
      showToast(`Lỗi check hạn mức: ${errMsg}`, "error", 12000)
    } finally {
      await loadAll().catch(() => {})
      setIsCheckingAllQuota(false)
    }
  }

  // Download Extension
  const handleDownloadExtension = async () => {
    try {
      await api.saveCookieExtension()
      showToast("Đã lưu Cookie Extension vào máy!")
    } catch (err: any) {
      console.error(err)
    }
  }

  // Filtered Proxies
  const filteredProxies = useMemo(() => {
    return proxies.filter((p) => {
      // 1. Status filter
      if (proxyFilter === "live" && !(p.ip || p.status === "live")) return false
      if (proxyFilter === "die" && p.status !== "die") return false
      if (proxyFilter === "untested" && (p.ip || p.status === "live" || p.status === "die")) return false

      // 2. Search query
      if (proxySearchQuery.trim()) {
        const q = proxySearchQuery.toLowerCase()
        return (
          p.host.toLowerCase().includes(q) ||
          p.port.toString().includes(q) ||
          (p.ip && p.ip.toLowerCase().includes(q)) ||
          (p.country && p.country.toLowerCase().includes(q))
        )
      }
      return true
    })
  }, [proxies, proxyFilter, proxySearchQuery])

  // Calculated Stats
  const liveAccountsCount = accounts.filter((a) => a.status !== "die").length
  const liveProxiesCount = proxies.filter((p) => p.ip || p.status === "live").length
  const deadProxiesCount = proxies.filter((p) => p.status === "die").length
  const untestedProxiesCount = proxies.filter((p) => !p.ip && p.status !== "live" && p.status !== "die").length

  return (
    <div className="flex flex-col gap-4 pb-12">
      {/* 1. TOP METRIC & KPI BAR */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Card 1: Tài khoản Muse */}
        <Card className="p-3.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50 text-purple-600 font-bold">
              <Users2 className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Tài Khoản Muse.ai
              </div>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-lg font-bold text-slate-900">
                  {liveAccountsCount} / {accounts.length}
                </span>
                <span className="text-[11px] text-emerald-600 font-semibold">Nick Live</span>
              </div>
            </div>
          </div>
          <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200 font-bold px-1.5">
            Auto Rotate
          </Badge>
        </Card>

        {/* Card 2: Proxy Datacenter US */}
        <Card className="p-3.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 font-bold">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Proxy Datacenter US
              </div>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-lg font-bold text-slate-900">
                  {liveProxiesCount} / {proxies.length}
                </span>
                <span className="text-[11px] text-emerald-600 font-semibold">Live Hoạt Động</span>
              </div>
            </div>
          </div>
          <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-bold px-1.5">
            US Datacenter
          </Badge>
        </Card>

        {/* Card 3: Cơ chế Chống Trảm Nick 1-1 */}
        <Card className="p-3.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 font-bold">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Bảo Vệ Độc Lập
              </div>
              <div className="text-xs font-bold text-slate-800 mt-0.5">
                1 Nick = 1 IP Riêng Biệt
              </div>
              <div className="text-[10px] text-slate-400">
                Local Tunnel Forwarder an toàn
              </div>
            </div>
          </div>
        </Card>

        {/* Card 4: Quick Action Bar */}
        <Card className="p-2.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs flex items-center justify-between gap-1.5">
          <Button
            size="sm"
            onClick={() => handleChromeLogin()}
            className="flex-1 h-9 gap-1 text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs rounded-lg cursor-pointer px-2"
            title="Mở trình duyệt Chrome để đăng nhập tài khoản Muse.ai"
          >
            <Laptop className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span className="truncate">+ Đăng Nhập</span>
          </Button>

          <Button
            size="sm"
            onClick={() => setIsProxyModalOpen(true)}
            className="flex-1 h-9 gap-1 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs rounded-lg cursor-pointer px-2"
            title="Dán nhanh danh sách Proxy US vào hệ thống"
          >
            <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-100" />
            <span className="truncate">+ Nạp Proxy</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={loadAll}
            disabled={isLoading}
            className="h-9 w-8.5 p-0 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer shrink-0 border-slate-200"
            title="Làm mới dữ liệu"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </Button>
        </Card>
      </div>

      {/* Toast Message Bar if active */}
      {message && (
        <div
          className={`flex items-center justify-between p-3 rounded-xl text-xs font-semibold shadow-2xs animate-in fade-in border ${
            messageTone === "error"
              ? "bg-rose-50/95 border-rose-200 text-rose-900"
              : "bg-purple-50/90 border-purple-200/90 text-purple-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {messageTone === "error" ? (
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-purple-600 shrink-0" />
            )}
            <span>{message}</span>
          </div>
          <button
            onClick={() => setMessage("")}
            className={`text-xs px-2 cursor-pointer ${
              messageTone === "error"
                ? "text-rose-400 hover:text-rose-700"
                : "text-purple-400 hover:text-purple-700"
            }`}
          >
            ✕
          </button>
        </div>
      )}

      {/* 2. MAIN WORKSPACE (SPLIT VIEW) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* ============================================================ */}
        {/* COLUMN 1: QUẢN LÝ TÀI KHOẢN (ACCOUNTS) - 7 COLS (60%) */}
        {/* ============================================================ */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <Card className="bg-white border border-slate-200/90 shadow-2xs rounded-xl overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  onChange={handleToggleSelectAll}
                  className="h-4 w-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                  title="Chọn tất cả nick"
                />
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Tài Khoản Muse.ai ({accounts.length})
                </span>
                <Badge variant="secondary" className="text-[10px] bg-slate-100 text-slate-600 font-semibold">
                  Tự động phân luồng
                </Badge>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isCheckingAllQuota || accounts.length === 0}
                  onClick={() => void handleBatchCheckQuota(false)}
                  className="h-7 px-2 text-[11px] font-semibold text-indigo-700 border-indigo-200 bg-indigo-50/50 hover:bg-indigo-50 gap-1 rounded-lg cursor-pointer"
                  title="Kiểm tra hạn mức 5h và hàng tuần của toàn bộ tài khoản"
                >
                  <Gauge className={`h-3 w-3 text-indigo-600 ${isCheckingAllQuota ? "animate-spin" : ""}`} />
                  <span>{isCheckingAllQuota ? "Đang check hạn mức..." : "Check hạn mức tất cả"}</span>
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBatchRenewAccounts}
                  className="h-7 px-2 text-[11px] font-semibold text-slate-600 hover:text-slate-900 gap-1 rounded-lg"
                  title="Kiểm tra trạng thái đăng nhập của toàn bộ tài khoản"
                >
                  <KeyRound className="h-3 w-3 text-purple-600" />
                  <span>Kiểm tra Cookie tất cả</span>
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadExtension}
                  className="h-7 px-2 text-[11px] font-semibold text-slate-700 border-slate-200 hover:bg-slate-50 gap-1 rounded-lg"
                  title="Tải extension nhập cookie Muse.ai tự động"
                >
                  <Download className="h-3 w-3 text-blue-500" />
                  <span className="hidden sm:inline">Extension</span>
                </Button>
              </div>
            </div>

            {/* BATCH ACTION BAR: Appears when 1 or more accounts are checked */}
            {selectedAccountIds.length > 0 && (
              <div className="bg-purple-50/90 border-b border-purple-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs transition-all animate-in fade-in">
                <div className="flex items-center gap-2">
                  <Badge className="bg-purple-700 hover:bg-purple-700 text-white text-[11px] font-bold">
                    Đã chọn {selectedAccountIds.length} nick
                  </Badge>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Batch Assign Proxy Select */}
                  <Select onValueChange={handleBatchAssignProxy}>
                    <SelectTrigger className="h-7.5 text-[11px] font-semibold bg-white border-purple-200 text-purple-900 min-w-[170px] rounded-lg">
                      <Globe className="h-3 w-3 text-purple-600 mr-1 shrink-0" />
                      <SelectValue placeholder="Gán Proxy hàng loạt..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="round-robin">
                        <div className="flex items-center gap-1 font-semibold text-purple-700">
                          <ArrowRightLeft className="h-3 w-3 text-purple-600" />
                          <span>Xoay vòng tự động các Proxy</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="direct">
                        <span className="text-slate-500 italic">Trực tiếp (Không dùng proxy)</span>
                      </SelectItem>
                      {proxies.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          <div className="flex items-center gap-1.5 font-mono text-[11px]">
                            <span>{getCountryFlag(p.country_code)}</span>
                            <span>{p.host}:{p.port}</span>
                            <span className="text-slate-400 font-sans">({p.country_code || "US"})</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isCheckingAllQuota}
                    onClick={() => void handleBatchCheckQuota(true)}
                    className="h-7.5 text-[11px] font-semibold text-indigo-700 bg-white border-indigo-200 hover:bg-indigo-50 gap-1 rounded-lg cursor-pointer"
                  >
                    <Gauge className={`h-3 w-3 text-indigo-600 ${isCheckingAllQuota ? "animate-spin" : ""}`} />
                    <span>Check hạn mức</span>
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleBatchRenewAccounts}
                    className="h-7.5 text-[11px] font-semibold text-slate-700 bg-white border-purple-200 hover:bg-slate-50 gap-1 rounded-lg"
                  >
                    <RotateCw className="h-3 w-3 text-purple-600" />
                    <span>Test Cookie</span>
                  </Button>

                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setIsBatchDeleteModalOpen(true)}
                    className="h-7.5 text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white gap-1 rounded-lg"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Xoá {selectedAccountIds.length} nick</span>
                  </Button>
                </div>
              </div>
            )}

            {/* List of Account Cards */}
            <div className="p-3 flex flex-col gap-2.5 max-h-[68vh] overflow-y-auto">
              {accounts.length === 0 ? (
                <div className="py-16 text-center flex flex-col items-center justify-center">
                  <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                    <Users2 className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold text-slate-800">
                    Chưa có tài khoản Muse.ai nào
                  </p>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm">
                    Nhấn nút bên dưới để mở Chrome và đăng nhập nick Muse.ai của bạn. Hệ thống sẽ tự động lưu phiên làm việc.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => handleChromeLogin()}
                    className="mt-4 h-8 px-4 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white gap-1.5 shadow-sm rounded-lg"
                  >
                    <Laptop className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Đăng Nhập Tài Khoản Đầu Tiên (Chrome)</span>
                  </Button>
                </div>
              ) : (
                accounts.map((acc, idx) => {
                  const isSelected = selectedAccountIds.includes(acc.id)
                  const assignedProxy = proxies.find(
                    (p) => p.id === acc.proxy_id || p.raw === acc.proxy
                  )
                  const isLive = acc.status !== "die"

                  return (
                    <div
                      key={acc.id}
                      className={`p-3 rounded-xl border transition-all flex flex-col items-start justify-between gap-3 ${
                        isSelected
                          ? "bg-purple-50/50 border-purple-300 shadow-xs"
                          : "bg-slate-50/50 hover:bg-slate-50 border-slate-200/80 hover:border-slate-300"
                      }`}
                    >
                      {/* Left: Checkbox + Avatar + Nick Title */}
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectAccount(acc.id)}
                          className="h-4 w-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer shrink-0"
                        />

                        {/* Avatar Circle with Live/Die status dot */}
                        <div className="relative shrink-0">
                          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold flex items-center justify-center text-sm shadow-xs">
                            {acc.name ? acc.name.charAt(0).toUpperCase() : "#"}
                          </div>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
                              isLive ? "bg-emerald-500 ring-2 ring-emerald-500/20" : "bg-rose-500"
                            }`}
                            title={isLive ? "Tài khoản sẵn sàng" : "Cookie hết hạn / Cần đăng nhập lại"}
                          />
                        </div>

                        {/* Account Name & Stats */}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900 truncate">
                              {acc.name}
                            </span>
                            <Badge
                              variant="outline"
                              className={`text-[9px] font-bold px-1.5 py-0 ${
                                isLive
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                            >
                              {isLive ? "Sẵn sàng" : "Cần đăng nhập lại"}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono mt-0.5">
                            <span>Đã tạo: {acc.total_count || 0} video</span>
                            <span>•</span>
                            <span className="truncate max-w-[140px] text-slate-400">
                              {acc.email || `ID: ${acc.id.slice(0, 14)}...`}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Quota 5h & Weekly Section */}
                      <AccountQuotaStrip quota={acc.quota} lastError={acc.last_error} />

                      {/* Right: Proxy Selector Pill + Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2 w-full justify-start pt-2 border-t border-slate-200/60">
                        <Select value={acc.network_mode || "proxy"} disabled={acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota} onValueChange={mode => { void chromeAction(acc.id, mode === "urban" ? "network-urban" : "proxy") }}>
                          <SelectTrigger className="h-7.5 w-40 text-[11px] bg-white"><SelectValue /></SelectTrigger>
                          <SelectContent><SelectItem value="proxy">Proxy / Trực tiếp</SelectItem><SelectItem value="urban">Urban VPN</SelectItem></SelectContent>
                        </Select>
                        {/* Interactive Proxy Selector */}
                        <div className="min-w-[185px] sm:w-52">
                          <Select
                            disabled={acc.network_mode === "urban" || acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota}
                            value={
                              acc.proxy_id ||
                              (acc.proxy && acc.proxy !== "direct" ? acc.proxy : "direct")
                            }
                            onValueChange={(val) => handleAccountProxyChange(acc.id, val)}
                          >
                            <SelectTrigger className="h-7.5 text-[11px] font-medium border-slate-200 bg-white shadow-2xs rounded-lg px-2">
                              <SelectValue placeholder="Chọn proxy...">
                                {acc.proxy && acc.proxy !== "direct" ? (
                                  <div className="flex items-center gap-1.5 truncate">
                                    <span>{getCountryFlag(assignedProxy?.country_code)}</span>
                                    <span className="font-mono text-[11px] font-semibold text-slate-800 truncate">
                                      {assignedProxy ? `${assignedProxy.host}:${assignedProxy.port}` : acc.proxy_label || acc.proxy}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 italic text-[10.5px]">Trực tiếp (Không proxy)</span>
                                )}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              <SelectItem value="direct">
                                <span className="text-slate-500 italic">Trực tiếp (Không proxy)</span>
                              </SelectItem>
                              {proxies.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  <div className="flex items-center gap-1.5 font-mono text-[11px]">
                                    <span>{getCountryFlag(p.country_code)}</span>
                                    <span>{p.host}:{p.port}</span>
                                    <span className="text-slate-400 font-sans">
                                      ({p.country_code || "US"}
                                      {p.latency_ms ? ` - ${p.latency_ms}ms` : ""})
                                    </span>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Re-login Button (Chrome) */}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => { void chromeAction(acc.id, "open") }}
                          disabled={acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota}
                          className="h-7.5 px-2 text-[10.5px] font-semibold text-slate-700 hover:text-slate-900 border-slate-200 hover:bg-white rounded-lg gap-1 cursor-pointer shadow-2xs"
                          title="Mở lại Chrome để làm mới phiên đăng nhập hoặc kiểm tra"
                        >
                          <Laptop className="h-3 w-3 text-cyan-600" />
                          <span>Mở Chrome</span>
                        </Button>
                        {acc.network_mode === "urban" && <Button variant="outline" size="sm" className="h-7.5 text-[10.5px]" disabled={acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota} onClick={() => { void chromeAction(acc.id, "urban") }}>Cài Urban</Button>}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7.5 px-2.5 text-[10.5px] font-semibold text-indigo-700 border-indigo-200 bg-indigo-50/40 hover:bg-indigo-50 hover:text-indigo-800 gap-1 rounded-lg cursor-pointer shadow-2xs"
                          disabled={acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota}
                          onClick={() => { void handleCheckAccountQuota(acc) }}
                          title="Mở Chrome profile của tài khoản để kiểm tra hạn mức 5h và tuần trên Muse.ai"
                        >
                          <Gauge className={`h-3 w-3 ${quotaBusyId === acc.id ? "animate-spin" : ""}`} />
                          <span>{quotaBusyId === acc.id ? "Đang check…" : "Check hạn mức"}</span>
                        </Button>
                        <Button variant="outline" size="sm" className="h-7.5 text-[10.5px]" disabled={acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota} onClick={() => { void chromeAction(acc.id, "ip") }}>{chromeBusy === acc.id ? "Đang xử lý…" : "Kiểm tra IP Chrome"}</Button>
                        <Button variant="outline" size="sm" className="h-7.5 text-[10.5px]" disabled={acc.busy || chromeBusy === acc.id || quotaBusyId === acc.id || isCheckingAllQuota} onClick={() => { void chromeAction(acc.id, "close") }}>Đóng Chrome</Button>
                        {quotaErrors[acc.id] && (
                          <div className="w-full text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <span className="truncate" title={quotaErrors[acc.id]}>
                              Lỗi check hạn mức: {quotaErrors[acc.id]}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setQuotaErrors((prev) => {
                                  const next = { ...prev }
                                  delete next[acc.id]
                                  return next
                                })
                              }
                              className="text-rose-400 hover:text-rose-700 font-bold cursor-pointer shrink-0"
                              aria-label="Đóng lỗi hạn mức"
                            >
                              ✕
                            </button>
                          </div>
                        )}
                        {ipResults[acc.id] && <span className={`w-full text-right text-[11px] ${ipResults[acc.id].country_code === "US" ? "text-emerald-700" : "text-amber-700"}`}>IP Chrome: {ipResults[acc.id].ip} · {ipResults[acc.id].country_code} · Kiểm tra lúc {new Date(ipResults[acc.id].checked_at * 1000).toLocaleTimeString("vi-VN")}</span>}
                        {acc.network_mode === "urban" && <p className="w-full text-right text-[10px] text-slate-500">Chọn United States trong Urban. IP này áp dụng cho Chrome; kết nối riêng của backend không qua tiện ích.</p>}

                        {/* Delete Account Button */}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setAccountToDelete({ id: acc.id, name: acc.name })}
                          className="h-7.5 w-7.5 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Xoá tài khoản này"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </Card>
        </div>

        {/* ============================================================ */}
        {/* COLUMN 2: KHO PROXY DATACENTER US - 5 COLS (40%) */}
        {/* ============================================================ */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          <Card className="bg-white border border-slate-200/90 shadow-2xs rounded-xl overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-emerald-600" />
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Proxy US ({proxies.length})
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {proxies.length > 0 && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isCheckingAllProxies}
                      onClick={handleCheckAllProxies}
                      className="h-7 text-[11px] font-semibold text-purple-700 border-purple-200 bg-purple-50/60 hover:bg-purple-100/60 gap-1 rounded-lg cursor-pointer"
                      title="Kiểm tra IP thực tế và độ trễ toàn bộ proxy"
                    >
                      <Zap className={`h-3 w-3 ${isCheckingAllProxies ? "animate-spin text-purple-600" : "text-amber-500"}`} />
                      <span>{isCheckingAllProxies ? checkAllProgress || "Đang check..." : "Check tất cả"}</span>
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsClearProxiesModalOpen(true)}
                      className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      title="Xoá toàn bộ proxy"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsProxyModalOpen(true)}
                  className="h-7 text-[11px] font-semibold text-emerald-700 border-emerald-200 bg-emerald-50/50 hover:bg-emerald-100/50 gap-1 rounded-lg cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Dán thêm</span>
                </Button>
              </div>
            </div>

            {/* Filter & Search Bar for Proxies */}
            <div className="p-2.5 bg-slate-50/60 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              {/* Filter Pills */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setProxyFilter("all")}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                    proxyFilter === "all"
                      ? "bg-white text-slate-900 shadow-2xs border border-slate-200"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Tất cả ({proxies.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProxyFilter("live")}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                    proxyFilter === "live"
                      ? "bg-white text-emerald-700 shadow-2xs border border-emerald-200"
                      : "text-slate-500 hover:text-emerald-700"
                  }`}
                >
                  Live ({liveProxiesCount})
                </button>
                {deadProxiesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setProxyFilter("die")}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                      proxyFilter === "die"
                        ? "bg-white text-rose-700 shadow-2xs border border-rose-200"
                        : "text-slate-500 hover:text-rose-700"
                    }`}
                  >
                    Lỗi ({deadProxiesCount})
                  </button>
                )}
                {untestedProxiesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setProxyFilter("untested")}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                      proxyFilter === "untested"
                        ? "bg-white text-slate-700 shadow-2xs border border-slate-200"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Chưa test ({untestedProxiesCount})
                  </button>
                )}
              </div>

              {/* Search Box */}
              <div className="relative">
                <Search className="h-3 w-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <Input
                  type="text"
                  placeholder="Lọc host/IP..."
                  value={proxySearchQuery}
                  onChange={(e) => setProxySearchQuery(e.target.value)}
                  className="h-6.5 w-28 sm:w-36 pl-6 pr-2 text-[10.5px] bg-white border-slate-200 rounded-md"
                />
              </div>
            </div>

            {/* List of Proxies */}
            <div className="p-3 flex flex-col gap-2 max-h-[64vh] overflow-y-auto">
              {filteredProxies.length === 0 ? (
                <div className="py-12 text-center flex flex-col items-center justify-center">
                  <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                    <Globe className="h-5 w-5" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700">
                    {proxies.length === 0
                      ? "Chưa có proxy nào"
                      : "Không tìm thấy proxy phù hợp với bộ lọc"}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Nhấn "Dán thêm" để nạp nhanh danh sách proxy US
                  </p>
                </div>
              ) : (
                filteredProxies.map((prx) => {
                  const isChecking = testingProxyId === prx.id || isCheckingAllProxies
                  const isLive = prx.ip || prx.status === "live"
                  const isDead = prx.status === "die"
                  const assignedAccs = accounts.filter(
                    (a) => a.proxy_id === prx.id || a.proxy === prx.raw
                  )

                  return (
                    <div
                      key={prx.id}
                      className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/40 hover:bg-slate-50 transition flex flex-col gap-1.5"
                    >
                      {/* Line 1: Flag + Host:Port + Protocol + Status Badge */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm shrink-0">{getCountryFlag(prx.country_code)}</span>
                          <span className="font-mono text-xs font-bold text-slate-900 truncate">
                            {prx.host}:{prx.port}
                          </span>
                          <Badge variant="outline" className="text-[8.5px] uppercase font-mono py-0 px-1 text-slate-500 bg-white">
                            {prx.protocol}
                          </Badge>
                        </div>

                        {/* Status Badge */}
                        <div className="shrink-0 flex items-center gap-1">
                          {isDead ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <XCircle className="h-2.5 w-2.5" />
                              Lỗi IP
                            </span>
                          ) : isLive ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              Live
                            </span>
                          ) : (
                            <span className="text-[9.5px] text-slate-400 font-medium">Chưa test</span>
                          )}
                        </div>
                      </div>

                      {/* Line 2: Real IP + Latency & Action Buttons */}
                      <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono gap-2 pt-0.5 border-t border-slate-100">
                        <div className="flex items-center gap-1.5 truncate">
                          {prx.ip ? (
                            <>
                              <span className="text-emerald-700 font-semibold truncate">IP: {prx.ip}</span>
                              <span>•</span>
                              <span className="truncate">{prx.city || prx.country || "US"}</span>
                              {prx.latency_ms ? (
                                <>
                                  <span>•</span>
                                  <span className={prx.latency_ms < 500 ? "text-emerald-600 font-bold" : "text-amber-600"}>
                                    ⚡ {prx.latency_ms}ms
                                  </span>
                                </>
                              ) : null}
                            </>
                          ) : (
                            <span className="text-slate-400 italic font-sans text-[10px]">
                              Chưa kiểm tra thông số IP
                            </span>
                          )}
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-1 shrink-0 font-sans">
                          <button
                            type="button"
                            disabled={isChecking}
                            onClick={() => handleCheckProxy(prx)}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 hover:border-slate-300 shadow-2xs transition cursor-pointer"
                            title="Kiểm tra kết nối của Proxy này"
                          >
                            <RotateCw className={`h-2.5 w-2.5 ${isChecking ? "animate-spin text-purple-600" : "text-emerald-600"}`} />
                            <span>Check</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setProxyToDelete(prx.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition cursor-pointer"
                            title="Xoá proxy này"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Line 3: Show which account is currently using this proxy */}
                      {assignedAccs.length > 0 && (
                        <div className="flex items-center gap-1 pt-0.5">
                          <span className="text-[9.5px] text-purple-700 bg-purple-50/80 px-1.5 py-0.2 rounded border border-purple-100 font-medium truncate">
                            👤 Gán cho: {assignedAccs.map((a) => a.name).join(", ")}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* QUICK PROXY IMPORT DIALOG */}
      <Dialog open={isProxyModalOpen} onOpenChange={setIsProxyModalOpen}>
        <DialogContent className="sm:max-w-[560px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Globe className="h-4 w-4 text-emerald-600" />
              <span>Dán Danh Sách Proxy US Dùng Nhanh</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 pt-1">
              Dán danh sách proxy (mỗi dòng 1 proxy). Hệ thống tự động nhận diện mọi định dạng:
              <br />
              <code className="text-slate-800 font-mono text-[11px] bg-slate-100 px-1 py-0.2 rounded">ip:port</code> hoặc{" "}
              <code className="text-slate-800 font-mono text-[11px] bg-slate-100 px-1 py-0.2 rounded">ip:port:user:pass</code> hoặc{" "}
              <code className="text-slate-800 font-mono text-[11px] bg-slate-100 px-1 py-0.2 rounded">user:pass@ip:port</code>
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 flex flex-col gap-2">
            <Textarea
              rows={8}
              placeholder="203.0.113.10:6014&#10;198.51.100.15:3128:user1:pass1&#10;user2:pass2@192.0.2.18:8000"
              value={proxyListText}
              onChange={(e) => setProxyListText(e.target.value)}
              className="font-mono text-xs border-slate-200 rounded-xl"
            />

            <div className="flex items-center justify-between text-xs px-1">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={autoAssign}
                  onChange={(e) => setAutoAssign(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Tự động gán đều (xoay vòng) cho các tài khoản đang có</span>
              </label>

              {parsedProxyCount > 0 && (
                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 font-bold text-[10px]">
                  ✓ Nhận diện {parsedProxyCount} proxy hợp lệ
                </Badge>
              )}
            </div>
          </div>

          <DialogFooter className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsProxyModalOpen(false)}
              className="h-8 text-xs font-semibold rounded-lg"
            >
              Đóng
            </Button>
            <Button
              size="sm"
              onClick={handleSaveProxies}
              disabled={!proxyListText.trim()}
              className="h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs rounded-lg cursor-pointer"
            >
              Lưu & Tự Động Kiểm Tra Ngay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM SINGLE ACCOUNT DELETE DIALOG */}
      <Dialog open={!!accountToDelete} onOpenChange={(open) => !open && setAccountToDelete(null)}>
        <DialogContent className="sm:max-w-[420px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-rose-600" />
              <span>Xác Nhận Xoá Tài Khoản</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-2">
              Bạn có chắc chắn muốn xoá tài khoản <strong className="text-slate-900">"{accountToDelete?.name}"</strong>? Profile Chrome và cookie của tài khoản này sẽ được dọn dẹp an toàn.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setAccountToDelete(null)} className="h-8 text-xs font-semibold rounded-lg">
              Huỷ
            </Button>
            <Button size="sm" onClick={executeDeleteAccount} className="h-8 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs rounded-lg">
              Xác Nhận Xoá
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM BATCH ACCOUNT DELETE DIALOG */}
      <Dialog open={isBatchDeleteModalOpen} onOpenChange={setIsBatchDeleteModalOpen}>
        <DialogContent className="sm:max-w-[420px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-rose-600" />
              <span>Xác Nhận Xoá {selectedAccountIds.length} Tài Khoản</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-2">
              Bạn có chắc chắn muốn xoá tất cả <strong className="text-slate-900">{selectedAccountIds.length} tài khoản</strong> đã chọn? Hành động này sẽ dọn dẹp profile Chrome của các tài khoản đã chọn.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setIsBatchDeleteModalOpen(false)} className="h-8 text-xs font-semibold rounded-lg">
              Huỷ
            </Button>
            <Button size="sm" onClick={executeBatchDeleteAccounts} className="h-8 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs rounded-lg">
              Xác Nhận Xoá Hàng Loạt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM SINGLE PROXY DELETE DIALOG */}
      <Dialog open={!!proxyToDelete} onOpenChange={(open) => !open && setProxyToDelete(null)}>
        <DialogContent className="sm:max-w-[400px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-rose-600" />
              <span>Xác Nhận Xoá Proxy</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-2">
              Bạn có chắc chắn muốn xoá proxy này khỏi danh sách?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setProxyToDelete(null)} className="h-8 text-xs font-semibold rounded-lg">
              Huỷ
            </Button>
            <Button size="sm" onClick={executeDeleteProxy} className="h-8 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs rounded-lg">
              Xoá Proxy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM CLEAR ALL PROXIES DIALOG */}
      <Dialog open={isClearProxiesModalOpen} onOpenChange={setIsClearProxiesModalOpen}>
        <DialogContent className="sm:max-w-[420px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-rose-600" />
              <span>Xoá Toàn Bộ {proxies.length} Proxy</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-2">
              Bạn có chắc chắn muốn xoá toàn bộ danh sách proxy đã nạp? Các tài khoản đang dùng sẽ chuyển về kết nối trực tiếp.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setIsClearProxiesModalOpen(false)} className="h-8 text-xs font-semibold rounded-lg">
              Huỷ
            </Button>
            <Button size="sm" onClick={executeClearProxies} className="h-8 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs rounded-lg">
              Xoá Tất Cả
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
