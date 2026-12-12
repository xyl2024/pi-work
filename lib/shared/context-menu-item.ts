export interface ContextMenuItem {
  key: string;
  label?: string;
  ariaLabel?: string;
  onSelect: () => void;
  destructive?: boolean;
  separatorBefore?: boolean;
  disabled?: boolean;
}
