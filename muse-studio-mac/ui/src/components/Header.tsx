"use client"

import React, { useState, useEffect, useSyncExternalStore } from "react"
import {
  RotateCw,
  User,
  Film,
  Users2,
  Terminal,
  ChevronDown,
  Sparkles,
  Globe,
  Laptop,
  EyeOff,
  Eye,
  SlidersHorizontal,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { api, Account, chromeSession } from "@/lib/api"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"

interface HeaderProps {
  currentTab: string
  onTabChange: (tab: string) => void
  activeAccountsCount: number
  runningTasksCount: number
  completedTasksCount: number
  completedMediaCount?: number
  proxiesCount: number
  onRefresh?: () => void
  onAddAccount?: () => void
  onAddProxy?: () => void
  isRefreshing?: boolean
  onStartStudioRender?: () => void
  studioActiveCount?: number
  isStudioRendering?: boolean
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  onTabChange,
  activeAccountsCount,
  runningTasksCount,
  completedTasksCount,
  completedMediaCount,
  proxiesCount,
  onRefresh,
  onAddAccount,
  onAddProxy,
  isRefreshing = false,
  onStartStudioRender,
  studioActiveCount,
  isStudioRendering = false,
}) => {
  const chrome = useSyncExternalStore(chromeSession.subscribe, chromeSession.getSnapshot, chromeSession.getSnapshot)
  const [chromeBusy, setChromeBusy] = useState(false)
  const [chromeError, setChromeError] = useState("")
  const [chromeAccounts, setChromeAccounts] = useState<Account[]>([])
  const actual = chrome.data?.browsers || []
  const mixedChrome = actual.some(browser => browser.visible === true) && actual.some(browser => browser.visible !== true)
  const prefShow = chrome.data ? chrome.data.showChromeWindow !== false : true
  const showChrome = actual.length > 0 ? actual.every(browser => browser.visible === true) : prefShow

  useEffect(() => {
    void api.getChromeStatus().catch(() => {})
  }, [])

  const handleToggleChrome = async (accountId?: string) => {
    if (chromeBusy) return
    const nextVal = accountId ? true : !showChrome
    setChromeBusy(true)
    setChromeError("")
    try {
      if (nextVal) {
        const result = await api.showChrome(accountId)
        if (result.needsSelection) {
          setChromeAccounts(await api.getAccounts())
          return
        }
      } else {
        await api.hideChrome()
      }
      setChromeAccounts([])
    } catch (err: any) { setChromeError(err.message || String(err)) }
    finally { setChromeBusy(false) }
  }

  const getPageTitle = () => {
    switch (currentTab) {
      case "studio":
      case "queue":
        return {
          title: "Studio Tạo Video Hàng Loạt",
          badge: "Shopee Auto-Pilot",
          desc: "Tự động phân loại ngách, góc quay POV & tạo video AI",
        }
      case "finder":
        return {
          title: "Tìm Sản Phẩm Shopee Affiliate API",
          badge: "Hoa Hồng · Bán Chạy · Ngách",
          desc: "Săn SP từ Open API Shopee, tích chọn nhiều SP tự động quét ảnh vào Studio",
        }
      case "completed":
        return {
          title: "Kho Video Thành Phẩm",
          badge: `${completedMediaCount ?? completedTasksCount} video`,
          desc: "Xem nhanh, xuất hàng loạt chuẩn 9:16 cho Reels / TikTok",
        }
      case "kols":
        return {
          title: "Thư Viện KOL & Mẫu Diễn Viên",
          badge: "Khoá Khuôn Mặt",
          desc: "Quản lý ảnh đại diện diễn viên lưu vĩnh viễn trên máy Mac",
        }
      case "accounts":
        return {
          title: "Quản Lý Tài Khoản & Proxy US",
          badge: `${activeAccountsCount} Nick`,
          desc: "Phiên đăng nhập Muse.ai & hệ thống định tuyến proxy song song",
        }
      case "logs":
        return {
          title: "Nhật Ký & Trạng Thái Hệ Thống",
          badge: "Console Live",
          desc: "Theo dõi luồng xử lý thời gian thực và gỡ lỗi tác vụ",
        }
      default:
        return {
          title: "Muse Studio Mac",
          badge: "Pro",
          desc: "Hệ thống tự động hoá video AI",
        }
    }
  }

  const pageInfo = getPageTitle()

  return (
    <header className="sticky top-0 z-20 w-full border-b border-slate-200/80 bg-white/95 backdrop-blur shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5">
        {/* Left: Active Page Breadcrumb & Title */}
        <div className="flex items-center gap-2.5">
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 tracking-tight leading-none">
                {pageInfo.title}
              </h2>
              {pageInfo.badge && (
                <Badge
                  variant="secondary"
                  className="px-2.5 py-0.5 text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200/80 whitespace-nowrap"
                >
                  {pageInfo.badge}
                </Badge>
              )}
            </div>
            <span className="text-xs text-slate-500 mt-0.5 line-clamp-1">
              {pageInfo.desc}
            </span>
          </div>
        </div>

        {/* Right: Account Pills & Action Buttons */}
        <div className="flex items-center gap-2.5">
          {/* Account Selector Pill */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50/90 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 transition shadow-2xs">
                <div className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-slate-200 text-slate-600">
                  <User className="h-3 w-3" />
                </div>
                <div className="flex flex-col text-left leading-tight">
                  <span className="font-semibold text-slate-800 text-xs truncate max-w-[130px] whitespace-nowrap">
                    {activeAccountsCount > 0 ? `Tài khoản (${activeAccountsCount})` : "Chưa có nick"}
                  </span>
                </div>
                <ChevronDown className="h-3 w-3 text-slate-400 ml-0.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => onTabChange("accounts")}>
                Quản lý tài khoản & Proxy...
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Proxy Selector Pill */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50/90 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 transition shadow-2xs">
                <div className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <Globe className="h-3 w-3" />
                </div>
                <div className="flex flex-col text-left leading-tight">
                  <span className="font-semibold text-slate-800 text-xs truncate max-w-[130px] whitespace-nowrap">
                    {proxiesCount > 0 ? `Proxy (${proxiesCount} IP)` : "IP Trực tiếp"}
                  </span>
                </div>
                <ChevronDown className="h-3 w-3 text-slate-400 ml-0.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => onTabChange("accounts")}>
                Cài đặt Proxy US Datacenter...
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Visibility only: Chrome and its extensions continue in the background. */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => { void handleToggleChrome() }}
            disabled={chromeBusy || !chrome.data}
            aria-label={showChrome ? "Chrome: HIỆN" : "Chrome: CHẠY ẨN"}
            aria-pressed={!showChrome}
            className={`h-7.5 px-2.5 gap-1.5 font-semibold text-xs border shadow-2xs transition cursor-pointer ${
              !showChrome
                ? "bg-purple-50 border-purple-300 text-purple-700 hover:bg-purple-100"
                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
            title="Chạy ẩn: Chrome xử lý ngầm hoàn toàn (--headless=new), không bật cửa sổ lên màn hình. Bấm để chuyển đổi."
          >
            {!showChrome ? (
              <>
                <EyeOff className="h-3.5 w-3.5 text-purple-600" />
                <span className="hidden sm:inline">{chromeBusy ? "Đang chuyển…" : !chrome.data ? "Chrome: —" : mixedChrome ? "Chrome: Một phần" : actual.length ? "Chrome: CHẠY ẨN (Đang ngầm)" : "Chrome: CHẠY ẨN"}</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 text-slate-500" />
                <span className="hidden sm:inline">{chromeBusy ? "Đang chuyển…" : actual.length ? "Chrome: ĐANG HIỆN" : "Chrome: SẼ HIỆN"}</span>
              </>
            )}
          </Button>
          {(chromeError || chrome.error) && <span role="alert" className="max-w-64 text-xs text-rose-600">{chromeError || chrome.error}</span>}
          <Dialog open={chromeAccounts.length > 0} onOpenChange={open => { if (!open && !chromeBusy) setChromeAccounts([]) }}>
            <DialogContent>
              <DialogHeader><DialogTitle>Chọn tài khoản mở Chrome</DialogTitle><DialogDescription>Mở đúng profile đã lưu của tài khoản.</DialogDescription></DialogHeader>
              {chromeAccounts.map(account => <Button key={account.id} variant="outline" disabled={chromeBusy} onClick={() => { void handleToggleChrome(account.id) }}>{account.name || account.id}</Button>)}
            </DialogContent>
          </Dialog>

          {/* Refresh Button */}
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="h-7.5 px-2.5 gap-1 font-semibold text-xs border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs whitespace-nowrap"
            title="Làm mới trạng thái dữ liệu"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-orange-500" : ""}`} />
            <span className="hidden md:inline">Làm mới</span>
          </Button>

          {/* Login Chrome Button */}
          <Button
            size="sm"
            onClick={onAddAccount}
            className="h-7.5 px-3 gap-1.5 font-semibold text-xs bg-slate-900 hover:bg-slate-800 text-white shadow-sm transition whitespace-nowrap"
          >
            <Laptop className="h-3.5 w-3.5 text-cyan-400" />
            <span>Đăng Nhập Chrome</span>
          </Button>

          {/* Primary Action Button: Tạo Video Hàng Loạt (Ghim góc phải Top Header - Luôn mở để xếp hàng) */}
          {(currentTab === "studio" || currentTab === "queue") && onStartStudioRender && (
            <Button
              size="sm"
              onClick={onStartStudioRender}
              disabled={studioActiveCount !== undefined && studioActiveCount === 0}
              className="h-8 px-3.5 gap-1.5 font-bold text-xs bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white shadow-md shadow-orange-500/25 active:scale-95 transition whitespace-nowrap rounded-xl cursor-pointer"
              title="Tạo video cho các sản phẩm đã chọn (tự động xếp hàng nếu đang render)"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-200 animate-pulse" />
              <span>TẠO VIDEO ({studioActiveCount ?? 0})</span>
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
