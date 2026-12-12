"use client"

import React from "react"
import { Film, Play, ListOrdered, Users2, ShieldCheck, Sparkles } from "lucide-react"
import { Card } from "@/components/ui/card"

interface KpiMetricsProps {
  completedVideosCount: number
  runningTasksCount: number
  queuedTasksCount: number
  activeAccountsCount: number
  proxiesCount: number
}

export const KpiMetrics: React.FC<KpiMetricsProps> = ({
  completedVideosCount = 0,
  runningTasksCount = 0,
  queuedTasksCount = 0,
  activeAccountsCount = 1,
  proxiesCount = 0,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
      {/* Card 1: VIDEO ĐÃ HOÀN THÀNH */}
      <Card className="p-4 bg-white border border-slate-200/90 shadow-2xs hover:shadow-xs transition">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Video Đã Hoàn Thành
          </span>
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Film className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-black tracking-tight text-emerald-600">
          {completedVideosCount} <span className="text-sm font-semibold text-emerald-700/80">video</span>
        </div>
        <div className="mt-1 text-[11px] text-slate-500 font-medium flex items-center justify-between">
          <span>Sẵn sàng đăng TikTok / Reels</span>
          <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded font-semibold text-[10px]">
            1080p FHD
          </span>
        </div>
      </Card>

      {/* Card 2: ĐANG RENDER */}
      <Card className="p-4 bg-white border border-slate-200/90 shadow-2xs hover:shadow-xs transition">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Đang Render Thời Gian Thực
          </span>
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-50 text-blue-600">
            <Play className="h-3.5 w-3.5 fill-current text-blue-600" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-black tracking-tight text-blue-600">
          {runningTasksCount} <span className="text-sm font-semibold text-blue-700/80">tác vụ</span>
        </div>
        <div className="mt-1 text-[11px] text-slate-500 font-medium flex items-center justify-between">
          <span>{runningTasksCount > 0 ? "Đang sinh hình ảnh & video" : "Chưa có tác vụ đang chạy"}</span>
          {runningTasksCount > 0 && (
            <span className="text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded font-semibold text-[10px] animate-pulse">
              Đang sinh video
            </span>
          )}
        </div>
      </Card>

      {/* Card 3: HÀNG ĐỢI CHỜ */}
      <Card className="p-4 bg-white border border-slate-200/90 shadow-2xs hover:shadow-xs transition">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Hàng Đợi Đang Chờ
          </span>
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <ListOrdered className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-black tracking-tight text-amber-600">
          {queuedTasksCount} <span className="text-sm font-semibold text-amber-700/80">tác vụ</span>
        </div>
        <div className="mt-1 text-[11px] text-slate-500 font-medium flex items-center justify-between">
          <span>{queuedTasksCount > 0 ? "Chờ luồng trống tiếp theo" : "Hàng đợi đang rảnh"}</span>
          <span className="text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded font-semibold text-[10px]">
            Tự động gán luồng
          </span>
        </div>
      </Card>

      {/* Card 4: TÀI KHOẢN AI SẴN SÀNG */}
      <Card className="p-4 bg-white border border-slate-200/90 shadow-2xs hover:shadow-xs transition">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Tài Khoản AI Sẵn Sàng
          </span>
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-purple-50 text-purple-600">
            <Users2 className="h-3.5 w-3.5" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-black tracking-tight text-slate-900">
          {activeAccountsCount} <span className="text-sm font-semibold text-slate-500">tài khoản</span>
        </div>
        <div className="mt-1 text-[11px] text-slate-500 font-medium flex items-center justify-between">
          <span>{proxiesCount > 0 ? `Đã nạp ${proxiesCount} Proxy US` : "Chạy IP trực tiếp"}</span>
          <span className="text-purple-700 bg-purple-50 px-1.5 py-0.2 rounded font-semibold text-[10px]">
            Chrome CDP
          </span>
        </div>
      </Card>
    </div>
  )
}
