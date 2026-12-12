"use client"

import React, { useState, useEffect } from "react"
import { Terminal, RotateCw, Copy, Check } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

export const TabLogs: React.FC = () => {
  const [logs, setLogs] = useState<string[]>([])
  const [copied, setCopied] = useState(false)

  const fetchLogs = async () => {
    try {
      const items = await api.getLogs()
      setLogs(items)
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    fetchLogs()
    const timer = setInterval(fetchLogs, 2500)
    return () => clearInterval(timer)
  }, [])

  const handleCopyLogs = () => {
    navigator.clipboard.writeText(logs.join("\n"))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="flex flex-col gap-4 pb-12">
      <div className="flex items-center justify-between p-3.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Terminal className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Nhật Ký Hệ Thống & Tự Động Hoá CDP
            </h3>
            <p className="text-[11px] text-slate-500">
              Ghi lại chi tiết tiến trình crawl Shopee, xoay vòng tài khoản, gửi lệnh sinh video
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchLogs}
            className="h-8 gap-1.5 text-xs font-semibold text-slate-700"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>Làm mới</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyLogs}
            className="h-8 gap-1.5 text-xs font-semibold text-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Đã sao chép" : "Sao chép toàn bộ"}</span>
          </Button>
        </div>
      </div>

      <Card className="bg-slate-950 p-4 border-slate-800 rounded-xl shadow-inner font-mono text-xs text-slate-300 min-h-[450px] max-h-[600px] overflow-y-auto">
        {logs.length === 0 ? (
          <div className="text-slate-500 italic">Đang lắng nghe nhật ký hệ thống...</div>
        ) : (
          <div className="flex flex-col gap-1">
            {logs.map((line, idx) => (
              <div key={idx} className="leading-relaxed hover:bg-slate-900/60 px-1 rounded">
                <span className="text-slate-600 select-none mr-2">{idx + 1}</span>
                <span
                  className={
                    line.includes("error") || line.includes("Lỗi")
                      ? "text-rose-400"
                      : line.includes("completed") || line.includes("thành công")
                      ? "text-emerald-400"
                      : line.includes("CDP") || line.includes("Chrome")
                      ? "text-cyan-400"
                      : "text-slate-300"
                  }
                >
                  {line}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
