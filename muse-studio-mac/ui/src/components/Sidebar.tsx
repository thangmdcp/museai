"use client"

import React, { useState, useEffect } from "react"
import {
  Sparkles,
  Film,
  Users2,
  SlidersHorizontal,
  Terminal,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Globe,
  Radio,
  Layers,
  ShoppingBag,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"

interface SidebarProps {
  currentTab: string
  onTabChange: (tab: string) => void
  queuedCount?: number
  completedCount?: number
  kolsCount?: number
  accountsCount?: number
  proxiesCount?: number
  chromeAlive?: boolean
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onTabChange,
  queuedCount = 0,
  completedCount = 0,
  kolsCount = 0,
  accountsCount = 0,
  proxiesCount = 0,
  chromeAlive = true,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false)

  // Load collapse preference from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("muse_sidebar_collapsed")
      if (saved !== null) {
        setIsCollapsed(saved === "true")
      }
    } catch {}
  }, [])

  const toggleCollapse = () => {
    const nextVal = !isCollapsed
    setIsCollapsed(nextVal)
    try {
      localStorage.setItem("muse_sidebar_collapsed", String(nextVal))
    } catch {}
  }

  const navItems = [
    {
      id: "studio",
      label: "Studio Tạo Video",
      shortLabel: "Studio",
      icon: Sparkles,
      badge: queuedCount > 0 ? `${queuedCount}` : undefined,
      badgeColor: "bg-orange-500 text-white",
      description: "Dán link Shopee, tự động hoá & tạo video hàng loạt",
    },
    {
      id: "finder",
      label: "Tìm Sản Phẩm API",
      shortLabel: "Tìm SP",
      icon: ShoppingBag,
      badge: "API",
      badgeColor: "bg-amber-500 text-white",
      description: "Tìm SP hoa hồng cao qua Shopee Affiliate API & Import quét ảnh",
    },
    {
      id: "completed",
      label: "Kho Video Thành Phẩm",
      shortLabel: "Kho Video",
      icon: Film,
      badge: completedCount > 0 ? `${completedCount}` : undefined,
      badgeColor: "bg-emerald-600 text-white",
      description: "Lưới video đã render, xem nhanh & xuất hàng loạt",
    },
    {
      id: "kols",
      label: "Thư Viện KOL & Mẫu",
      shortLabel: "Kho KOL",
      icon: Users2,
      badge: kolsCount > 0 ? `${kolsCount}` : undefined,
      badgeColor: "bg-indigo-600 text-white",
      description: "Khoá nhân vật diễn viên, quản lý visual mẫu",
    },
    {
      id: "accounts",
      label: "Tài Khoản & Proxy US",
      shortLabel: "Tài Khoản",
      icon: SlidersHorizontal,
      badge: accountsCount > 0 ? `${accountsCount} Nick` : undefined,
      badgeColor: "bg-sky-600 text-white",
      description: "Quản lý phiên Muse.ai & nạp proxy song song",
    },
    {
      id: "logs",
      label: "Nhật Ký Hệ Thống",
      shortLabel: "Nhật Ký",
      icon: Terminal,
      description: "Live console & lịch sử tác vụ",
    },
  ]

  return (
    <aside
      className={`relative z-30 flex flex-col border-r border-slate-200/90 bg-white/95 backdrop-blur select-none transition-all duration-300 ease-in-out shrink-0 ${
        isCollapsed ? "w-[68px]" : "w-[225px]"
      }`}
    >
      {/* 1. App Brand Header */}
      <div className="flex items-center h-14 px-3.5 border-b border-slate-100/90">
        <div className="flex items-center gap-2.5 overflow-hidden">
          {/* Redesigned Premium Logo Icon */}
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs overflow-hidden ring-1 ring-black/5 hover:scale-105 transition-transform duration-200">
            <svg
              width="36"
              height="36"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="h-full w-full"
            >
              <defs>
                <linearGradient id="muse-logo-bg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#FF4B2B" />
                  <stop offset="0.5" stopColor="#FF416C" />
                  <stop offset="1" stopColor="#7C3AED" />
                </linearGradient>
                <filter id="muse-logo-shadow" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="1.2" stdDeviation="1.2" floodColor="#000000" floodOpacity="0.25" />
                </filter>
              </defs>
              <rect width="32" height="32" rx="8" fill="url(#muse-logo-bg)" />
              <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" stroke="white" strokeOpacity="0.3" fill="none" />
              <g filter="url(#muse-logo-shadow)">
                <path
                  d="M7 23.5V11.2C7 9.8 8.5 8.9 9.8 9.7L16 14L22.2 9.7C23.5 8.9 25 9.8 25 11.2V23.5C25 24.1 24.3 24.5 23.8 24.1L21.5 22.3V13.8L16.8 17.2C16.3 17.5 15.7 17.5 15.2 17.2L10.5 13.8V22.3L8.2 24.1C7.7 24.5 7 24.1 7 23.5Z"
                  fill="#FFFFFF"
                />
              </g>
            </svg>
          </div>
          {!isCollapsed && (
            <div className="flex items-center min-w-0 transition-opacity duration-200">
              <span className="text-[15px] font-extrabold tracking-tight text-slate-900 truncate">
                Muse Studio
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 2. Navigation List */}
      <nav className="flex-1 flex flex-col gap-1.5 p-2.5 overflow-y-auto scrollbar-none">
        <div className="px-2 py-1">
          {!isCollapsed && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Quy Trình Sản Xuất
            </span>
          )}
        </div>

        {navItems.map((item) => {
          const Icon = item.icon
          const isActive =
            currentTab === item.id || (item.id === "studio" && currentTab === "queue")

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`group relative flex items-center gap-3 w-full rounded-xl px-2.5 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              } ${isCollapsed ? "justify-center px-0" : ""}`}
              title={isCollapsed ? `${item.label} - ${item.description}` : item.description}
            >
              <Icon
                className={`h-4 w-4 shrink-0 transition-transform group-hover:scale-110 ${
                  isActive ? "text-orange-400" : "text-slate-500 group-hover:text-slate-800"
                }`}
              />

              {!isCollapsed && (
                <div className="flex items-center justify-between flex-1 min-w-0">
                  <span className="truncate text-left">{item.label}</span>
                  {item.badge && (
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full shrink-0 ml-1.5 shadow-2xs ${
                        isActive ? "bg-white/20 text-white" : item.badgeColor
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}

              {/* Floating Tooltip when Collapsed */}
              {isCollapsed && (
                <div className="absolute left-full ml-2 z-50 hidden group-hover:flex flex-col bg-slate-900 text-white text-xs px-2.5 py-1.5 rounded-lg shadow-lg whitespace-nowrap pointer-events-none">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold">{item.label}</span>
                    {item.badge && (
                      <span className="text-[9px] bg-orange-500 text-white px-1 py-0.2 rounded">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 font-normal">{item.description}</span>
                </div>
              )}
            </button>
          )
        })}
      </nav>

      {/* 3. Bottom Status & Collapse Toggle */}
      <div className="p-2.5 border-t border-slate-100 bg-slate-50/50 flex flex-col gap-2">
        {/* Connection status indicator */}
        {!isCollapsed ? (
          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-white border border-slate-200/80 text-[11px] shadow-2xs">
            <div className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  chromeAlive ? "bg-emerald-500 animate-pulse" : "bg-rose-500"
                }`}
              />
              <span className="font-semibold text-slate-700">
                {chromeAlive ? "Chrome CDP Sẵn Sàng" : "Chrome Offline"}
              </span>
            </div>
            <span className="text-[10px] font-mono font-bold text-slate-500">
              {proxiesCount} IP
            </span>
          </div>
        ) : (
          <div
            className="flex items-center justify-center py-1"
            title={chromeAlive ? "Chrome CDP Sẵn Sàng" : "Chrome Offline"}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                chromeAlive ? "bg-emerald-500 animate-pulse" : "bg-rose-500"
              }`}
            />
          </div>
        )}

        {/* Collapse Button */}
        <button
          type="button"
          onClick={toggleCollapse}
          className="flex items-center justify-center gap-1.5 w-full py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition shadow-2xs cursor-pointer"
          title={isCollapsed ? "Mở rộng thanh menu (Sidebar)" : "Thu gọn thanh menu (Sidebar)"}
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span>Thu gọn menu</span>
            </>
          )}
        </button>
      </div>
    </aside>
  )
}
