import { useId, useRef, useState } from 'react'
import { Camera, Upload, X } from 'lucide-react'

export function ImageDropzone({
  file,
  onSelect,
  label = 'Upload Item Photograph (Optional, max 5MB)',
}: {
  file: File | null
  onSelect: (file: File | null) => void
  label?: string
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const inputId = useId()
  const hintId = useId()
  const errId = useId()
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')

  const handleFile = (f: File | null) => {
    setError('')
    if (!f) {
      setPreview(null)
      onSelect(null)
      return
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
      setError('Please select a JPEG, PNG, or WebP image.')
      return
    }
    if (f.size > 5 * 1024 * 1024) {
      setError('Image must be 5MB or smaller.')
      return
    }
    setPreview(URL.createObjectURL(f))
    onSelect(f)
  }

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-describedby={error ? `${hintId} ${errId}` : hintId}
        className="sr-only"
        onChange={(e) => handleFile(e.target.files?.[0] || null)}
      />

      {!file || !preview ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-describedby={hintId}
          className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-6 text-center hover:border-brand-500 transition-colors"
        >
          <div className="flex items-center gap-2 text-brand-600 dark:text-indigo-400 mb-1.5">
            <Camera className="h-5 w-5" />
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Tap to capture photo or choose image
          </p>
          <p id={hintId} className="text-xs text-slate-500 mt-0.5">JPEG, PNG, or WebP up to 5MB</p>
        </button>
      ) : (
        <div className="relative rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-900">
          <img src={preview} alt="Selected item preview" className="h-48 w-full object-contain" />
          <button
            type="button"
            onClick={() => handleFile(null)}
            aria-label="Remove selected image"
            className="absolute top-2 right-2 rounded-full bg-slate-900/80 p-1.5 text-white hover:bg-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && <p id={errId} role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  )
}
