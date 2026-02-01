import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import SkuManagement from "./pages/SkuManagement";
import PriceTrend from "./pages/PriceTrend";
import CityComparison from "./pages/CityComparison";
import AlertManagement from "./pages/AlertManagement";
import DataManagement from "./pages/DataManagement";
import RegionScore from "./pages/RegionScore";
import TaskManagement from "./pages/TaskManagement";

function Router() {
  return (
    <Switch>
      <Route path={"/"} component={Home} />
      <Route path={"/sku"} component={SkuManagement} />
      <Route path={"/price-trend"} component={PriceTrend} />
      <Route path={"/city-comparison"} component={CityComparison} />
      <Route path={"/alerts"} component={AlertManagement} />
      <Route path={"/data"} component={DataManagement} />
      <Route path={"/region-score"} component={RegionScore} />
      <Route path={"/tasks"} component={TaskManagement} />
      <Route path={"/404"} component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
