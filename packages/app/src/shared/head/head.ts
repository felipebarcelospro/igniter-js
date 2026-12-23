/**
 * Configuration for page head metadata.
 */
export interface IgniterMetadata {
  title?: string;
  description?: string;
  ogImage?: string;
  ogType?: string;
  twitterCard?: string;
}

/**
 * Previous head state for restoration.
 */
export interface MetadataState {
  title: string;
  description: string;
  ogImage: string;
  ogType: string;
  twitterCard: string;
}

/**
 * Gets the current head state from the document.
 */
function getCurrentHead(): MetadataState {
  const descriptionMeta = document.querySelector('meta[name="description"]');
  const ogImageMeta = document.querySelector('meta[property="og:image"]');
  const ogTypeMeta = document.querySelector('meta[property="og:type"]');
  const twitterCardMeta = document.querySelector('meta[name="twitter:card"]');

  return {
    title: document.title,
    description: descriptionMeta?.getAttribute('content') || '',
    ogImage: ogImageMeta?.getAttribute('content') || '',
    ogType: ogTypeMeta?.getAttribute('content') || '',
    twitterCard: twitterCardMeta?.getAttribute('content') || '',
  };
}

/**
 * Updates the document head with the given config.
 * Returns the previous state for restoration.
 */
export function updateHead(config: IgniterMetadata): MetadataState {
  const previous = getCurrentHead();

  if (config.title) {
    document.title = config.title;
  }

  if (config.description) {
    const meta = document.querySelector('meta[name="description"]') || createMeta('name', 'description');
    meta.setAttribute('content', config.description);
  }

  if (config.ogImage) {
    const meta = document.querySelector('meta[property="og:image"]') || createMeta('property', 'og:image');
    meta.setAttribute('content', config.ogImage);
  }

  if (config.ogType) {
    const meta = document.querySelector('meta[property="og:type"]') || createMeta('property', 'og:type');
    meta.setAttribute('content', config.ogType);
  }

  if (config.twitterCard) {
    const meta = document.querySelector('meta[name="twitter:card"]') || createMeta('name', 'twitter:card');
    meta.setAttribute('content', config.twitterCard);
  }

  return previous;
}

/**
 * Restores the document head to a previous state.
 */
export function restoreHead(previous: MetadataState): void {
  document.title = previous.title;

  const descriptionMeta = document.querySelector('meta[name="description"]');
  if (descriptionMeta) descriptionMeta.setAttribute('content', previous.description);

  const ogImageMeta = document.querySelector('meta[property="og:image"]');
  if (ogImageMeta) ogImageMeta.setAttribute('content', previous.ogImage);

  const ogTypeMeta = document.querySelector('meta[property="og:type"]');
  if (ogTypeMeta) ogTypeMeta.setAttribute('content', previous.ogType);

  const twitterCardMeta = document.querySelector('meta[name="twitter:card"]');
  if (twitterCardMeta) twitterCardMeta.setAttribute('content', previous.twitterCard);
}

/**
 * Creates a meta element and appends it to the document head.
 */
function createMeta(attrName: string, attrValue: string): HTMLMetaElement {
  const meta = document.createElement('meta');
  meta.setAttribute(attrName, attrValue);
  document.head.appendChild(meta);
  return meta;
}
