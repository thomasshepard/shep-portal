import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { fetchTaskById, updateTask, deleteTask, FIELDS } from '../lib/tasks'
import TaskDetailView from '../components/TaskDetailView'

export default function TaskDetail() {
  const { taskId }  = useParams()
  const navigate    = useNavigate()
  const { session } = useAuth()
  const userId      = session?.user?.id

  const [task,    setTask]    = useState(null)
  const [loading, setLoading] = useState(true)
  const [toast,   setToast]   = useState(null)
  const [deleting, setDeleting] = useState(false) // waiting out the Undo window
  const deleteTimer = useRef(null)
  const deleteId    = useRef(null)

  // Leaving the page during the Undo window still deletes
  useEffect(() => () => {
    if (deleteTimer.current) {
      clearTimeout(deleteTimer.current)
      deleteTask(deleteId.current).catch(err => console.error('[TaskDetail] delete on leave failed:', err))
    }
  }, [])

  useEffect(() => {
    if (!taskId) return
    fetchTaskById(taskId)
      .then(setTask)
      .catch(() => setTask(null))
      .finally(() => setLoading(false))
  }, [taskId])

  async function handleUpdate(recordId, fields) {
    setTask(prev => prev ? { ...prev, fields: { ...prev.fields, ...fields } } : prev)
    try { await updateTask(recordId, fields) }
    catch { setToast('Failed to save') }
  }

  // Delete waits 5 seconds behind an Undo before it reaches Airtable.
  function handleDelete(t) {
    if (deleteTimer.current) return
    setDeleting(true)
    deleteId.current = t.id
    deleteTimer.current = setTimeout(async () => {
      deleteTimer.current = null
      try {
        await deleteTask(t.id)
        navigate('/tasks')
      } catch {
        setDeleting(false)
        showToast('Failed to delete')
      }
    }, 5000)
  }

  function undoDelete() {
    clearTimeout(deleteTimer.current)
    deleteTimer.current = null
    setDeleting(false)
  }

  function showToast(msg) {
    setToast(msg)
    setTimeout(() => setToast(null), 2500)
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48">
        <div className="w-6 h-6 border-2 border-slate-200 border-t-slate-600 rounded-full animate-spin" />
      </div>
    )
  }

  if (!task) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10 text-center">
        <p className="text-slate-500 mb-4">Task not found.</p>
        <button onClick={() => navigate('/tasks')} className="text-sm text-amber-600 hover:text-amber-800">
          ← Back to all tasks
        </button>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-800 text-white text-sm px-4 py-2 rounded-full shadow-lg">
          {toast}
        </div>
      )}
      {deleting && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-800 text-white text-sm pl-4 pr-2 py-2 rounded-full shadow-lg flex items-center gap-3 whitespace-nowrap">
          <span>Task deleted</span>
          <button onClick={undoDelete} className="text-amber-300 font-semibold px-2 py-0.5 rounded-full hover:bg-white/10">Undo</button>
        </div>
      )}
      <div className={`bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden transition-opacity ${deleting ? 'opacity-40 pointer-events-none' : ''}`} style={{ minHeight: '60vh' }}>
        <TaskDetailView
          task={task}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onClose={() => navigate('/tasks')}
          onToast={showToast}
          variant="page"
          currentUserId={userId}
        />
      </div>
    </div>
  )
}
