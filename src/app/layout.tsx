import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {title:"CHITRANYA BUSINESS OS",description:"One intelligent operations platform for every business."};
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }
