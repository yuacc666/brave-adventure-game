import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "勇者大冒险｜第一章测试版",
  description: "浏览器端2D横版动作冒险游戏，支持单人与同机双人。",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
