import { Input as InputPrimitive } from "@base-ui/react/input";
import type * as React from "react";

import { cn } from "@/lib/utils";
import { glassFieldClass, linenFieldClass, uiFieldClass } from "./glass";

function Input({
  className,
  type,
  appearance = "default",
  ...props
}: React.ComponentProps<"input"> & {
  appearance?: "default" | "glass" | "linen";
}) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        uiFieldClass,
        "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground disabled:bg-input/45 dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        appearance === "glass" && glassFieldClass,
        appearance === "linen" && linenFieldClass,
        className,
      )}
      {...props}
    />
  );
}

export { Input };
