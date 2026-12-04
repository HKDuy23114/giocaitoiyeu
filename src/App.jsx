import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { DiscordAuthProvider } from "./context/DiscordAuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import HomePage from "./pages/HomePage";

const DraftPage = lazy(() => import("./pages/DraftPage"));
const DraftCalculator = lazy(() => import("./pages/DraftCalculator"));
const DataPage = lazy(() => import("./pages/DataPage"));
const RoomsPage = lazy(() => import("./pages/RoomsPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const DiscordCallbackPage = lazy(() => import("./pages/DiscordCallbackPage"));

function RouteFallback() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "var(--text-secondary)",
        fontSize: "15px",
      }}
    >
      Đang tải giao diện...
    </div>
  );
}

function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "14px",
        padding: "24px",
        textAlign: "center",
      }}
    >
      <h1 style={{ margin: 0, fontFamily: "'Chakra Petch', sans-serif", fontSize: "28px" }}>
        Không tìm thấy trang này
      </h1>
      <p style={{ margin: 0, color: "var(--text-secondary)", maxWidth: "46ch" }}>
        Đường dẫn bạn vừa mở không tồn tại trong hệ thống HSR Draft Tool — Giỏ Cải Tôi Yêu.
      </p>
      <Link
        to="/"
        style={{
          padding: "10px 18px",
          borderRadius: "8px",
          background: "var(--team1-bg)",
          color: "#ffffff",
          fontWeight: 700,
          textDecoration: "none",
        }}
      >
        Quay về Trang chủ
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <DiscordAuthProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/draft" element={<DraftPage />} />
              <Route path="/rooms" element={<RoomsPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/calculator" element={<DraftCalculator />} />
              <Route path="/data" element={<DataPage />} />
              <Route path="/auth/discord/callback" element={<DiscordCallbackPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </DiscordAuthProvider>
    </ThemeProvider>
  );
}
