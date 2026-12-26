import toast from 'react-hot-toast'

/** A saved message with an Undo button. Undo closes the toast first, so it can't run twice. */
export function undoToast(message, undo) {
  toast((t) => (
    <span className="flex items-center gap-2 text-sm">
      {message}
      <button
        type="button"
        className="min-h-[44px] px-3 font-semibold text-blue-600"
        onClick={async () => {
          toast.dismiss(t.id)
          try {
            await undo()
          } catch (e) {
            toast.error(`Could not undo: ${e.message}`)
          }
        }}
      >
        Undo
      </button>
    </span>
  ), { duration: 7000 })
}
