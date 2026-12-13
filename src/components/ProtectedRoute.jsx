import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import LoadingSpinner from './LoadingSpinner'

export default function ProtectedRoute({ children }) {
  const { session, loading, isConsignor } = useAuth()
  const location = useLocation()

  if (loading) return <LoadingSpinner fullScreen />
  if (!session) return <Navigate to="/login" state={{ from: location }} replace />
  // A Stuff2Sold consignor login reaches nothing but their own items page.
  if (isConsignor && location.pathname !== '/my-items') return <Navigate to="/my-items" replace />
  return children
}
