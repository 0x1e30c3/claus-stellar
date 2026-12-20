export const glassButtonClass =
  "surface-glass-control theme-glass rounded-full text-white hover:text-white focus-visible:ring-white/70";

export const glassPanelClass =
  "surface-glass-panel theme-glass rounded-[1.5rem] text-white";

export const glassInsetClass =
  "surface-glass-inset theme-glass rounded-[1.75rem]";

export const glassSegmentedClass = "surface-glass-inset theme-glass rounded-xl";

export const glassFieldClass =
  "surface-glass-field theme-glass rounded-full text-white placeholder:text-white/65 focus-visible:border-white/35 focus-visible:ring-white/70 focus-visible:ring-offset-ink/80 disabled:bg-white/5";

export const glassPopoverClass =
  "surface-glass-popover theme-glass rounded-3xl text-white";

export const glassThemeClass = "theme-glass";

export const linenInsetClass =
  "rounded-(--dash-radius-sm) border border-foreground/10 bg-foreground/[0.035]";

/**
 * Shared text-field / picker-trigger surface. 44px on a phone, 40px on a
 * desktop, with the shape and shadow coming from --ui-* so a control looks at
 * home on the landing, in a linen dialog and in the dashboard alike.
 */
export const uiFieldClass =
  "h-11 sm:h-10 w-full min-w-0 rounded-(--ui-radius-field) border border-input bg-(--ui-field-bg) px-3 text-base shadow-(--ui-shadow-field) transition-[background-color,border-color,box-shadow,color] outline-none placeholder:text-muted-foreground hover:border-foreground/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/25 md:text-sm";

/** Kept as the name used by older callers; it is the one field vocabulary now. */
export const linenFieldClass = uiFieldClass;

/** Menus, selects and the calendar share one popover surface. */
export const uiPopoverClass =
  "rounded-(--ui-radius-popover) border border-(--ui-border-popover) bg-popover text-popover-foreground shadow-(--ui-shadow-popover) outline-none";

export const linenSegmentedClass =
  "rounded-xl border border-foreground/10 bg-foreground/[0.04]";
