import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { AuthProvider } from './hooks/useAuth'
import IOSInstallBanner from './components/IOSInstallBanner'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import PermRoute from './components/PermRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import Properties from './pages/Properties'
import PropertyDetail from './pages/PropertyDetail'
import Tools from './pages/Tools'
import ToolView from './pages/ToolView'
import Files from './pages/Files'
import LLCs from './pages/LLCs'
import LLCDetail from './pages/LLCDetail'
import Chickens from './pages/Chickens'
import FlockDetail from './pages/FlockDetail'
import AdminUsers from './pages/admin/AdminUsers'
import AdminLogs from './pages/admin/AdminLogs'
import AdminContent from './pages/admin/AdminContent'
import AdminAgents from './pages/admin/AdminAgents'
import AdminCrewAccess from './pages/admin/AdminCrewAccess'
import MaintenanceSubmit from './pages/MaintenanceSubmit'
import ErrorBoundary from './components/ErrorBoundary'
import Documents from './pages/Documents'
import Deals from './pages/Deals'
import DealsSearchCriteria from './pages/DealsSearchCriteria'
import HappyCuts from './pages/HappyCuts'
import HappyCutsClientDetail from './pages/HappyCutsClientDetail'
import HappyCutsGuide from './pages/HappyCutsGuide'
import ChickenIncubatorGuide from './pages/ChickenIncubatorGuide'
import Notifications from './pages/Notifications'
import NotificationSettings from './pages/NotificationSettings'
import DigestGuide from './pages/DigestGuide'
import Tasks from './pages/Tasks'
import TaskDetail from './pages/TaskDetail'
import Progress from './pages/Progress'
import Messages from './pages/Messages'
import Recipes from './pages/Recipes'
import Triage from './pages/Triage'
import TriageSetup from './pages/TriageSetup'
import TriageGuide from './pages/TriageGuide'
import Backlog from './pages/Backlog'
import PropertyListings from './pages/PropertyListings.jsx'
import CrossvilleDashboard from './pages/CrossvilleDashboard.jsx'
import Bitcoin from './pages/Bitcoin'
import Calls from './pages/Calls'
import Architecture from './pages/Architecture'
import Finances from './pages/Finances'
import BankDashboard from './pages/BankDashboard'
import Bookkeeping from './pages/Bookkeeping'
import BookkeepingGuide from './pages/BookkeepingGuide'
import Insurance from './pages/Insurance'
import Fleet from './pages/Fleet'
import FleetDetail from './pages/FleetDetail'
import FleetMaintenance from './pages/FleetMaintenance'
import JobSearch from './pages/JobSearch'
import LocalAI from './pages/LocalAI'
import RankExpand from './pages/RankExpand'
import Workstreams from './pages/Workstreams'
import YouTube from './pages/YouTube'
import MarketPulse from './pages/MarketPulse'
import MarketExplorer from './pages/MarketExplorer'
import WorkstreamShare from './pages/WorkstreamShare'
import Stuff2Sold from './pages/Stuff2Sold'
import Stuff2SoldConsignor from './pages/Stuff2SoldConsignor'
import Stuff2SoldPrices from './pages/Stuff2SoldPrices'
import Stuff2SoldPayoutForm from './pages/Stuff2SoldPayoutForm'
import Stuff2SoldLinks from './pages/Stuff2SoldLinks'

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Toaster position="top-right" toastOptions={{ duration: 4000 }} />
        <IOSInstallBanner />
        <ErrorBoundary>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/my-items" element={<ProtectedRoute><ErrorBoundary><Stuff2SoldConsignor /></ErrorBoundary></ProtectedRoute>} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to={localStorage.getItem('shep_last_route') || '/dashboard'} replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="properties" element={<PermRoute permission="properties"><ErrorBoundary><Properties /></ErrorBoundary></PermRoute>} />
            <Route path="properties/:id" element={<PermRoute permission="properties"><ErrorBoundary><PropertyDetail /></ErrorBoundary></PermRoute>} />
            <Route path="tools" element={<PermRoute permission="can_view_tools"><Tools /></PermRoute>} />
            <Route path="tools/:slug" element={<PermRoute permission="can_view_tools"><ToolView /></PermRoute>} />
            <Route path="files" element={<PermRoute permission="can_view_files"><Files /></PermRoute>} />
            <Route path="llcs" element={<PermRoute permission="llcs"><LLCs /></PermRoute>} />
            <Route path="llcs/:id" element={<PermRoute permission="llcs"><LLCDetail /></PermRoute>} />
            <Route path="chickens" element={<PermRoute permission="chickens"><Chickens /></PermRoute>} />
            <Route path="chickens/:id" element={<PermRoute permission="chickens"><FlockDetail /></PermRoute>} />
            <Route path="chickens/incubator-guide" element={<PermRoute permission="chickens"><ChickenIncubatorGuide /></PermRoute>} />
            <Route path="documents" element={<PermRoute permission="documents"><Documents /></PermRoute>} />
            <Route path="deals" element={<PermRoute permission="deals"><Deals /></PermRoute>} />
            <Route path="deals/search-criteria" element={<PermRoute permission="deals"><DealsSearchCriteria /></PermRoute>} />
            <Route path="listings" element={<PermRoute permission="can_view_listings"><PropertyListings /></PermRoute>} />
            <Route path="market" element={<PermRoute permission="can_view_listings"><ErrorBoundary><MarketPulse /></ErrorBoundary></PermRoute>} />
            <Route path="market/explorer" element={<PermRoute permission="can_view_listings"><ErrorBoundary><MarketExplorer /></ErrorBoundary></PermRoute>} />
            <Route path="listings/benwick" element={<PermRoute permission="can_view_listings"><CrossvilleDashboard /></PermRoute>} />
            <Route path="happy-cuts" element={<PermRoute permission="can_view_happy_cuts"><HappyCuts /></PermRoute>} />
            <Route path="happy-cuts/client/:id" element={<PermRoute permission="can_view_happy_cuts"><HappyCutsClientDetail /></PermRoute>} />
            <Route path="happy-cuts/guide" element={<PermRoute permission="can_view_happy_cuts"><HappyCutsGuide /></PermRoute>} />
            <Route path="fleet" element={<PermRoute permission="can_view_fleet"><ErrorBoundary><Fleet /></ErrorBoundary></PermRoute>} />
            <Route path="fleet/maintenance" element={<PermRoute permission="can_view_fleet"><ErrorBoundary><FleetMaintenance /></ErrorBoundary></PermRoute>} />
            <Route path="fleet/:id" element={<PermRoute permission="can_view_fleet"><ErrorBoundary><FleetDetail /></ErrorBoundary></PermRoute>} />
            <Route path="workstreams" element={<PermRoute permission="can_view_workstreams"><ErrorBoundary><Workstreams /></ErrorBoundary></PermRoute>} />
            <Route path="youtube" element={<PermRoute permission="can_view_youtube"><ErrorBoundary><YouTube /></ErrorBoundary></PermRoute>} />
            <Route path="notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
            <Route path="notifications/settings" element={<ProtectedRoute><NotificationSettings /></ProtectedRoute>} />
            <Route path="notifications/digest-guide" element={<ProtectedRoute><DigestGuide /></ProtectedRoute>} />
            <Route path="tasks" element={<PermRoute permission="can_view_tasks"><Tasks /></PermRoute>} />
            <Route path="tasks/:taskId" element={<PermRoute permission="can_view_tasks"><Tasks /></PermRoute>} />
            <Route path="tasks/:taskId/full" element={<PermRoute permission="can_view_tasks"><TaskDetail /></PermRoute>} />
            <Route path="progress" element={<AdminRoute><ErrorBoundary><Progress /></ErrorBoundary></AdminRoute>} />
            <Route path="messages" element={<ProtectedRoute><Messages /></ProtectedRoute>} />
            <Route path="messages/:channelId" element={<ProtectedRoute><Messages /></ProtectedRoute>} />
            <Route path="recipes" element={<PermRoute permission="can_view_recipes"><Recipes /></PermRoute>} />
            <Route path="triage" element={<PermRoute permission="can_view_triage"><Triage /></PermRoute>} />
            <Route path="triage/setup" element={<AdminRoute><TriageSetup /></AdminRoute>} />
            <Route path="triage/guide" element={<PermRoute permission="can_view_triage"><TriageGuide /></PermRoute>} />
            <Route path="backlog" element={<PermRoute permission="can_view_backlog"><Backlog /></PermRoute>} />
            <Route path="bitcoin" element={<AdminRoute><Bitcoin /></AdminRoute>} />
            <Route path="architecture" element={<AdminRoute><ErrorBoundary><Architecture /></ErrorBoundary></AdminRoute>} />
            <Route path="calls" element={<AdminRoute><ErrorBoundary><Calls /></ErrorBoundary></AdminRoute>} />
            <Route path="rank-expand" element={<AdminRoute><ErrorBoundary><RankExpand /></ErrorBoundary></AdminRoute>} />
            <Route path="stuff2sold" element={<AdminRoute><ErrorBoundary><Stuff2Sold /></ErrorBoundary></AdminRoute>} />
            <Route path="stuff2sold/links" element={<AdminRoute><ErrorBoundary><Stuff2SoldLinks /></ErrorBoundary></AdminRoute>} />
            <Route path="finances" element={<PermRoute permission="can_view_finances"><ErrorBoundary><Finances /></ErrorBoundary></PermRoute>} />
            <Route path="bank-dashboard" element={<PermRoute permission="can_view_bank_dashboard"><ErrorBoundary><BankDashboard /></ErrorBoundary></PermRoute>} />
            <Route path="bookkeeping" element={<PermRoute permission="can_view_bookkeeping"><ErrorBoundary><Bookkeeping /></ErrorBoundary></PermRoute>} />
            <Route path="bookkeeping/guide" element={<PermRoute permission="can_view_bookkeeping"><BookkeepingGuide /></PermRoute>} />
            <Route path="insurance" element={<PermRoute permission="can_view_insurance"><ErrorBoundary><Insurance /></ErrorBoundary></PermRoute>} />
            <Route path="local-ai" element={<AdminRoute><LocalAI /></AdminRoute>} />
            <Route
              path="admin"
              element={
                <AdminRoute>
                  <Navigate to="/admin/users" replace />
                </AdminRoute>
              }
            />
            <Route
              path="admin/users"
              element={
                <AdminRoute>
                  <AdminUsers />
                </AdminRoute>
              }
            />
            <Route
              path="admin/logs"
              element={
                <AdminRoute>
                  <AdminLogs />
                </AdminRoute>
              }
            />
            <Route
              path="admin/content"
              element={
                <AdminRoute>
                  <AdminContent />
                </AdminRoute>
              }
            />
            <Route
              path="admin/agents"
              element={
                <AdminRoute>
                  <AdminAgents />
                </AdminRoute>
              }
            />
            <Route
              path="admin/crew-access"
              element={
                <AdminRoute>
                  <AdminCrewAccess />
                </AdminRoute>
              }
            />
            <Route path="jobs" element={<AdminRoute><ErrorBoundary><JobSearch /></ErrorBoundary></AdminRoute>} />
          </Route>
          <Route path="maintenance-request" element={<MaintenanceSubmit />} />
          <Route path="s2s-prices/:link" element={<ErrorBoundary><Stuff2SoldPrices /></ErrorBoundary>} />
          <Route path="s2s-payout" element={<ErrorBoundary><Stuff2SoldPayoutForm /></ErrorBoundary>} />
          <Route path="share/:token" element={<WorkstreamShare />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </ErrorBoundary>
      </HashRouter>
    </AuthProvider>
  )
}
