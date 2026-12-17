import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { DiscordAuthProvider } from "./context/DiscordAuthContext";
import { LanguageProvider, useLanguage } from "./context/LanguageContext";
import { ThemeProvider } from "./context/ThemeContext";
import TopNavBar from "./components/TopNavBar";
import HomePage from "./pages/HomePage";

const DraftPage = lazy(() => import("./pages/DraftPage"));
const DraftCalculator = lazy(() => import("./pages/DraftCalculator"));
const DataPage = lazy(() => import("./pages/DataPage"));
const RoomsPage = lazy(() => import("./pages/RoomsPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const StatsPage = lazy(() => import("./pages/StatsPage"));
const BracketPage = lazy(() => import("./pages/BracketPage"));
const DiscordCallbackPage = lazy(() => import("./pages/DiscordCallbackPage"));

function RouteFallback() {
  const { t } = useLanguage();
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
      {t("common.loadingUi")}
    </div>
  );
}

function NotFoundPage() {
  const { t } = useLanguage();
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
        {t("common.notFoundTitle")}
      </h1>
      <p style={{ margin: 0, color: "var(--text-secondary)", maxWidth: "46ch" }}>
        {t("common.notFoundDesc")}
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
        {t("common.backHome")}
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <DiscordAuthProvider>
          <BrowserRouter>
            <TopNavBar />
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/draft" element={<DraftPage />} />
                <Route path="/rooms" element={<RoomsPage />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route path="/stats" element={<StatsPage />} />
                <Route path="/bracket" element={<BracketPage />} />
                <Route path="/calculator" element={<DraftCalculator />} />
                <Route path="/data" element={<DataPage />} />
                <Route path="/auth/discord/callback" element={<DiscordCallbackPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </DiscordAuthProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
}
