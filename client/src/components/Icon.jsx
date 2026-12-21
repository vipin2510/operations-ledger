import { ICONS } from './iconData.js';

// Renders one of the trusted static SVG strings. display:contents keeps the wrapper
// out of layout so the original CSS selectors keep working.
export function Icon({ name }) {
  const html = ICONS[name];
  if (!html) return null;
  return <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: html }} />;
}

// Small icon in the sized/colored "icon-dot" wrapper used throughout the original UI.
export function IconDot({ name, size, color, style }) {
  return (
    <span className="icon-dot" style={{ ...(size ? { width: size, height: size } : null), ...(color ? { color } : null), ...style }}>
      <Icon name={name} />
    </span>
  );
}
