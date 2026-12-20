"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";
import { uiFieldClass, uiPopoverClass } from "./glass";

const Select = SelectPrimitive.Root;
const SelectValue = SelectPrimitive.Value;

function SelectTrigger({
  className,
  children,
  ...props
}: SelectPrimitive.Trigger.Props) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        uiFieldClass,
        "group flex items-center gap-3 pr-2.5 text-left transition-[background-color,border-color,box-shadow,color,transform] active:scale-[0.99] data-popup-open:border-ring motion-reduce:transform-none",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        {children}
      </span>
      <SelectPrimitive.Icon className="flex size-6 shrink-0 items-center justify-center rounded-(--ui-radius-item) text-muted-foreground transition-colors group-hover:bg-accent group-hover:text-foreground">
        <ChevronDownIcon className="size-4 transition-transform duration-200 group-data-popup-open:rotate-180 motion-reduce:transition-none" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

function SelectContent({
  className,
  children,
  ...props
}: SelectPrimitive.Popup.Props) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        className="isolate z-[60] outline-none"
        sideOffset={6}
        collisionPadding={12}
        alignItemWithTrigger={false}
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn(
            uiPopoverClass,
            "max-h-(--available-height) w-(--anchor-width) origin-(--transform-origin) scroll-py-1.5 overflow-y-auto p-1.5 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:duration-150 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-closed:duration-100 motion-reduce:animate-none",
            className,
          )}
          {...props}
        >
          {children}
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  );
}

function SelectItem({
  className,
  children,
  ...props
}: SelectPrimitive.Item.Props & { children: React.ReactNode }) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "flex min-h-10 cursor-default items-center gap-2.5 rounded-(--ui-radius-item) px-2.5 py-2 text-sm transition-colors duration-100 outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-foreground",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="flex min-w-0 flex-1 items-center gap-2.5">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="flex size-5 shrink-0 items-center justify-center rounded-(--ui-radius-item) bg-primary text-primary-foreground animate-in zoom-in-75 duration-150 motion-reduce:animate-none">
        <CheckIcon className="size-3.5" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export type SelectOption<V extends string> = {
  value: V;
  label: string;
  /** Second line in the list only; the trigger shows just the label. */
  hint?: string;
};

/**
 * A select over a fixed list of string values: the replacement for a native
 * <select>, styled like the fields around it. Name it with `aria-labelledby`
 * (a visible label) or `aria-label`.
 */
function OptionSelect<V extends string>({
  value,
  onValueChange,
  options,
  id,
  disabled,
  title,
  className,
  placeholder,
  icon,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: V;
  onValueChange: (value: V) => void;
  options: readonly SelectOption<V>[];
  id?: string;
  disabled?: boolean;
  title?: string;
  className?: string;
  placeholder?: React.ReactNode;
  /** A small leading glyph, kept out of the popup so labels line up. */
  icon?: React.ReactNode;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next as V);
      }}
      items={options.map(({ value, label }) => ({ value, label }))}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        title={title}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={className}
      >
        {icon ? (
          <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4">
            {icon}
          </span>
        ) : null}
        <SelectValue className="truncate" placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="min-w-48">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            <span className="grid min-w-0 gap-0.5">
              <span className="truncate">{o.label}</span>
              {o.hint ? (
                <span className="text-xs leading-4 text-muted-foreground">
                  {o.hint}
                </span>
              ) : null}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export {
  OptionSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
};
