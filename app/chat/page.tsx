import type { Metadata } from "next";
import { PiStudio } from "../studio";

export const metadata: Metadata = {
  title: "4Router",
  description: "4Router的响应式嵌入式对话界面。",
};

export default function ChatWidgetPage() {
  return <PiStudio mode="chat-widget" />;
}
