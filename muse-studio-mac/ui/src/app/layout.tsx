import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "Muse Studio - Video Review Shopee & Affiliate Ads",
  description: "Bộ công cụ tự động tạo video review Shopee hàng loạt với Next.js và shadcn/ui",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-[#f8fafc] text-slate-900 font-sans antialiased selection:bg-orange-500 selection:text-white">
        {children}
      </body>
    </html>
  )
}
