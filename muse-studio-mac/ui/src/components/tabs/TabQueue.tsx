"use client"

import React, { useState, useEffect } from "react"
import {
  ListOrdered,
  Play,
  Pause,
  RotateCw,
  Trash2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Film,
  Sparkles,
  ExternalLink,
  Laptop,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import { api, Task, SystemStatus } from "@/lib/api"

interface TabQueueProps {
  onTabChange: (tab: string) => void
}

export const TabQueue: React.FC<TabQueueProps> = ({ onTabChange }) => {
  const [tasks, setTasks] = useState<Task[]>([])
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const fetchData = async () => {
    try {
      const [tList, sData] = await Promise.all([api.getTasks(100), api.getStatus()])
      setTasks(tList)
      setStatus(sData)
    } catch (err) {
      console.error("Error fetching queue tasks:", err)
    }
  }

  useEffect(() => {
    fetchData()
    const timer = setInterval(fetchData, 3000)
    return () => clearInterval(timer)
  }, [])

  const runningCount = tasks.filter((t) => t.status === "running").length
  const queuedCount = tasks.filter((t) => t.status === "queued").length
  const completedCount = tasks.filter((t) => (t.status === "completed" || t.status === "succeeded")).length
  const failedCount = tasks.filter((t) => t.status === "failed").length

  const handleClearCompleted = async () => {
    try {
      await api.clearTasks()
      await fetchData()
    } catch (err) {
      console.error(err)
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-12">
      {/* Top Status Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <Card className="p-3.5 bg-white border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Đang render</span>
            <div className="h-2 w-2 rounded-full bg-blue-500 animate-pulse" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-blue-600">{runningCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Tác vụ đang sinh hình/video</div>
        </Card>

        <Card className="p-3.5 bg-white border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Chờ trong hàng đợi</span>
            <Clock className="h-3.5 w-3.5 text-amber-500" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-amber-600">{queuedCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Sẽ chạy khi có luồng trống</div>
        </Card>

        <Card className="p-3.5 bg-white border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Đã hoàn thành</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-emerald-600">{completedCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Xem tại tab Video Đã Xong</div>
        </Card>

        <Card className="p-3.5 bg-white border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Trạng thái Chrome CDP</span>
            <Laptop className="h-3.5 w-3.5 text-indigo-500" />
          </div>
          <div className="mt-1.5 text-sm font-bold text-slate-800 flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                status?.chrome_alive ? "bg-emerald-500 animate-pulse" : "bg-slate-300"
              }`}
            />
            {status?.chrome_alive ? "Chrome đang mở" : "Chế độ nền sẵn sàng"}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Tối đa {status?.max_concurrency || 2} luồng song song
          </div>
        </Card>
      </div>

      {/* Main Queue Table Card */}
      <Card className="bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="flex items-center justify-between p-3.5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ListOrdered className="h-4 w-4 text-slate-700" />
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Danh sách tác vụ render ({tasks.length})
            </h3>
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-0.5 ml-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Tự động dọn dẹp khi xong
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchData}
              className="h-7 text-xs gap-1.5 font-semibold text-slate-700"
            >
              <RotateCw className="h-3 w-3" />
              <span>Làm mới</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleClearCompleted}
              className="h-7 text-xs gap-1.5 font-semibold text-rose-600 border-rose-200 hover:bg-rose-50"
            >
              <Trash2 className="h-3 w-3" />
              <span>Dọn dẹp tác vụ cũ</span>
            </Button>
          </div>
        </div>

        {tasks.length === 0 ? (
          <div className="py-16 text-center flex flex-col items-center justify-center">
            <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
              <Film className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700">Chưa có tác vụ nào trong hàng đợi</p>
            <p className="text-xs text-slate-400 mt-1">
              Hãy chuyển sang tab Studio để bắt đầu tạo video từ link Shopee.
            </p>
            <Button
              size="sm"
              onClick={() => onTabChange("studio")}
              className="mt-4 bg-slate-900 text-white font-semibold text-xs h-8"
            >
              Đến Studio Video Review
            </Button>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">Loại</TableHead>
                <TableHead>Mô tả / Kịch bản</TableHead>
                <TableHead className="w-36">Trạng thái</TableHead>
                <TableHead className="w-48">Tiến độ</TableHead>
                <TableHead className="w-32">Thời gian tạo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((task) => (
                <TableRow key={task.id}>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={`text-[10px] uppercase font-bold ${
                        task.mode === "video"
                          ? "bg-purple-50 text-purple-700 border-purple-200"
                          : "bg-blue-50 text-blue-700 border-blue-200"
                      }`}
                    >
                      {task.mode}
                    </Badge>
                  </TableCell>

                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-semibold text-xs text-slate-900 line-clamp-1">
                        {task.prompt}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 mt-0.5">
                        ID: {task.id}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell>
                    {(task.status === "running" || task.status === "recovering") && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
                        Đang tạo
                      </span>
                    )}
                    {task.status === "queued" && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        <Clock className="h-3 w-3" />
                        Chờ luồng
                      </span>
                    )}
                    {(task.status === "completed" || task.status === "succeeded") && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="h-3 w-3" />
                        Hoàn tất
                      </span>
                    )}
                    {task.status === "failed" && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                        <AlertTriangle className="h-3 w-3" />
                        Thất bại
                      </span>
                    )}
                  </TableCell>

                  <TableCell>
                    <div className="flex flex-col gap-1 w-full max-w-[220px]">
                      <Progress
                        value={
                          (task.status === "completed" || task.status === "succeeded")
                            ? 100
                            : (task.status === "running" || task.status === "recovering")
                            ? task.progress || 45
                            : 0
                        }
                        className="h-1.5"
                      />
                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                        <span className="font-mono font-semibold">
                          {(task.status === "completed" || task.status === "succeeded")
                            ? "100%"
                            : (task.status === "running" || task.status === "recovering")
                            ? `${Math.min(99, Math.max(1, task.progress || 5))}%`
                            : "0%"}
                        </span>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="font-mono text-[11px] text-slate-500">
                    {new Date(task.created_at * 1000).toLocaleTimeString("vi-VN")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  )
}
