/**
 * Reusable UI Components
 * Button, Modal, Card, and form helpers
 */

import React from 'react'

// ============ BUTTON ============

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'success'
  size?: 'sm' | 'md' | 'lg'
  isLoading?: boolean
  children: React.ReactNode
}

export function Button({
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled,
  children,
  className = '',
  ...props
}: ButtonProps) {
  const baseStyles =
    'font-medium rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed'

  const variantStyles: Record<string, string> = {
    primary:
      'bg-blue-500 text-white hover:bg-blue-600 active:bg-blue-700 disabled:hover:bg-blue-500',
    secondary:
      'bg-gray-200 text-gray-900 hover:bg-gray-300 active:bg-gray-400 disabled:hover:bg-gray-200',
    danger:
      'bg-red-500 text-white hover:bg-red-600 active:bg-red-700 disabled:hover:bg-red-500',
    success:
      'bg-green-500 text-white hover:bg-green-600 active:bg-green-700 disabled:hover:bg-green-500',
  }

  const sizeStyles: Record<string, string> = {
    sm: 'px-3 py-1 text-sm',
    md: 'px-4 py-2 text-base',
    lg: 'px-6 py-3 text-lg',
  }

  return (
    <button
      className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? 'Loading...' : children}
    </button>
  )
}

// ============ MODAL ============

interface ModalProps {
  isOpen: boolean
  title: string
  children: React.ReactNode
  onClose: () => void
  onConfirm?: () => void | Promise<void>
  confirmText?: string
  cancelText?: string
  isConfirming?: boolean
  size?: 'sm' | 'md' | 'lg'
}

export function Modal({
  isOpen,
  title,
  children,
  onClose,
  onConfirm,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isConfirming = false,
  size = 'md',
}: ModalProps) {
  if (!isOpen) return null

  const sizeStyles: Record<string, string> = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
  }

  return (
    // Covers only the visible area (above an iPhone keyboard), so the popup,
    // its focused field and its buttons all stay on screen while typing.
    <div
      className="fixed inset-x-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4"
      style={{ top: 'var(--vv-top, 0px)', height: 'var(--vv-height, 100vh)' }}
    >
      <div className={`bg-white rounded-lg shadow-xl ${sizeStyles[size]} w-full mx-0 max-h-full flex flex-col overflow-hidden`}>
        <div className="border-b border-gray-200 px-6 py-4 shrink-0">
          <h2 className="text-xl font-bold text-gray-900">{title}</h2>
        </div>

        <div className="px-6 py-4 overflow-y-auto">{children}</div>

        <div className="border-t border-gray-200 px-6 py-4 flex gap-3 justify-end shrink-0">
          <Button variant="secondary" onClick={onClose} disabled={isConfirming}>
            {cancelText}
          </Button>
          {onConfirm && (
            <Button
              variant="primary"
              onClick={onConfirm}
              isLoading={isConfirming}
            >
              {confirmText}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

// ============ CARD ============

interface CardProps {
  children: React.ReactNode
  className?: string
  onClick?: () => void
}

export function Card({ children, className = '', onClick }: CardProps) {
  return (
    <div
      className={`bg-white rounded-lg shadow-md p-6 ${
        onClick ? 'cursor-pointer hover:shadow-lg transition-shadow' : ''
      } ${className}`}
      onClick={onClick}
    >
      {children}
    </div>
  )
}

// ============ INPUT ============

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export function Input({ label, error, className = '', ...props }: InputProps) {
  return (
    <div className="mb-4 min-w-0">
      {label && (
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}
      <input
        className={`w-full max-w-full min-w-0 box-border px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
          error ? 'border-red-500' : ''
        } ${className}`}
        {...props}
      />
      {error && <p className="text-red-500 text-sm mt-1">{error}</p>}
    </div>
  )
}

// ============ SELECT ============

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  options: Array<{ value: string; label: string }>
}

export function Select({
  label,
  error,
  options,
  className = '',
  ...props
}: SelectProps) {
  return (
    <div className="mb-4">
      {label && (
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}
      <select
        className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
          error ? 'border-red-500' : ''
        } ${className}`}
        {...props}
      >
        <option value="">Select an option...</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p className="text-red-500 text-sm mt-1">{error}</p>}
    </div>
  )
}

// ============ SEARCHABLE SELECT ============

interface SearchableSelectProps {
  label?: string
  error?: string
  options: Array<{ value: string; label: string }>
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

export function SearchableSelect({
  label,
  error,
  options,
  value,
  onChange,
  placeholder = "Type to search...",
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  const [searchTerm, setSearchTerm] = React.useState('')
  const [highlightedIndex, setHighlightedIndex] = React.useState(-1)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)

  // Filter options based on search term
  const filteredOptions = options.filter(option =>
    option.label.toLowerCase().includes(searchTerm.toLowerCase())
  )

  // Get selected option label
  const selectedOption = options.find(option => option.value === value)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(e.target.value)
    setHighlightedIndex(-1)
    setIsOpen(true)
  }

  const handleInputFocus = () => {
    setIsOpen(true)
    setSearchTerm('')
  }

  // Keep the open list in view inside a scrolling popup. Typing re-filters
  // it, and a shorter list lets the popup scroll back up, so this runs on
  // every change, after layout.
  React.useEffect(() => {
    if (!isOpen) return
    const frame = requestAnimationFrame(() => listRef.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [isOpen, searchTerm, filteredOptions.length])

  const handleInputBlur = () => {
    // Delay closing to allow for option selection
    setTimeout(() => setIsOpen(false), 150)
  }

  const handleOptionClick = (option: { value: string; label: string }) => {
    onChange(option.value)
    setSearchTerm('')
    setIsOpen(false)
    setHighlightedIndex(-1)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        setIsOpen(true)
        setHighlightedIndex(0)
      }
      return
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIndex(prev =>
          prev < filteredOptions.length - 1 ? prev + 1 : prev
        )
        break
      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIndex(prev => prev > 0 ? prev - 1 : -1)
        break
      case 'Enter':
        e.preventDefault()
        if (highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
          handleOptionClick(filteredOptions[highlightedIndex])
        }
        break
      case 'Escape':
        setIsOpen(false)
        setHighlightedIndex(-1)
        inputRef.current?.blur()
        break
    }
  }

  return (
    <div className="mb-4 relative">
      {label && (
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
            error ? 'border-red-500' : ''
          }`}
          value={isOpen ? searchTerm : (selectedOption?.label || '')}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
        />
        <div className="absolute inset-y-0 right-0 flex items-center pr-2 pointer-events-none">
          <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      {/* The list sits in the normal flow (not floating) so a popup's scrolling
          body can't clip it; the popup grows and scrolls instead. */}
      {isOpen && filteredOptions.length > 0 && (
        <div
          ref={listRef}
          className="w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-sm overflow-y-auto"
          // Sized to the visible area (short windows, or above a phone keyboard)
          // so the input above it stays in view.
          style={{ maxHeight: 'min(15rem, calc(var(--vv-height, 100vh) * 0.3))' }}
        >
          {filteredOptions.map((option, index) => (
            <div
              key={option.value}
              className={`px-3 py-2 cursor-pointer hover:bg-gray-100 ${
                index === highlightedIndex ? 'bg-blue-50' : ''
              }`}
              onMouseDown={() => handleOptionClick(option)}
              onMouseEnter={() => setHighlightedIndex(index)}
            >
              {option.label}
            </div>
          ))}
        </div>
      )}

      {isOpen && filteredOptions.length === 0 && searchTerm && (
        <div className="w-full mt-1 bg-white border border-gray-300 rounded-lg p-3 text-gray-500 text-sm">
          No options found
        </div>
      )}

      {error && <p className="text-red-500 text-sm mt-1">{error}</p>}
    </div>
  )
}

// ============ PWA COMPONENTS ============

export { PWAInstallPrompt } from './PWAInstallPrompt'
export { OfflineIndicator } from './OfflineIndicator'
