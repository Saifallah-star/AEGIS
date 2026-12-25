import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { OverviewPage } from "./pages/OverviewPage";
import { WorkflowsPage } from "./pages/WorkflowsPage";
import { CatalogPage } from "./pages/CatalogPage";
import { SubagentDetailPage } from "./pages/SubagentDetailPage";
import { BeginnerGuidePage } from "./pages/BeginnerGuidePage";
import { InstallPage } from "./pages/InstallPage";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<OverviewPage />} />
      <Route path="/workflows" element={<WorkflowsPage />} />
      <Route path="/catalog" element={<CatalogPage />} />
      <Route path="/agents/:agentId" element={<SubagentDetailPage />} />
      <Route path="/guide" element={<BeginnerGuidePage />} />
      <Route path="/install" element={<InstallPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AppRoutes />
    </BrowserRouter>
  );
}
