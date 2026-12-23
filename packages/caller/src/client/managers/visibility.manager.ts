/**
 * Visibility helpers for pausing query activity when elements are offscreen.
 */
export class IgniterCallerClientVisibilityManager {
  /**
   * Observes an element and invokes `onChange` when intersection changes.
   *
   * @param element - DOM element to observe. When `null`, returns a no-op cleanup.
   * @param onChange - Callback with `true` when intersecting (visible).
   * @returns Cleanup function that disconnects the observer.
   */
  static observe(
    element: Element | null,
    onChange: (visible: boolean) => void,
  ): () => void {
    if (!element || typeof IntersectionObserver === 'undefined') {
      onChange(true)
      return () => undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        onChange(Boolean(entry?.isIntersecting))
      },
      { threshold: 0 },
    )

    observer.observe(element)
    return () => observer.disconnect()
  }

  /**
   * Returns whether the document is currently visible (not backgrounded).
   */
  static isDocumentVisible(): boolean {
    if (typeof document === 'undefined') return true
    return document.visibilityState !== 'hidden'
  }
}
