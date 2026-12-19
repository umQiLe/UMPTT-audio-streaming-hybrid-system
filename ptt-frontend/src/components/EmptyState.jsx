/**
 * EmptyState Component.
 *
 * Displays a placeholder UI when there is no content to show (e.g., empty lists, no data).
 * Centered vertically and horizontally within its container.
 *
 * @param {React.ComponentType} icon - The icon component to display (e.g., a Lucide icon).
 * @param {string} title - The main heading text for the empty state.
 * @param {string} message - A secondary description or instruction for the user.
 */
export default function EmptyState({ icon, title, message }) {
  const Icon = icon;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 px-3 py-5 text-center text-muted-foreground">
      <Icon className="size-10 text-muted-foreground" />
      <h3 className="mt-2 font-semibold text-foreground">
        {title}
      </h3>
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}
