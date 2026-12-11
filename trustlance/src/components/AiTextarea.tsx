import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import {
  LoaderCircle,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { transformText } from "@/lib/ai";
import {
  AI_CONTEXTS,
  getAiActions,
  type AiContextId,
} from "@/lib/ai-presets";

type NativeTextareaProps = Omit<
  ComponentProps<typeof Textarea>,
  "value" | "onChange"
>;

export type AiTextareaProps = NativeTextareaProps & {
  value: string;
  onValueChange: (value: string) => void;

  /** Which kind of text this field holds. Drives the AI actions. */
  aiContext: AiContextId;

  /** Optional extra context for better drafts, e.g. the project title. */
  aiHint?: string;
};

/**
 * Drop-in replacement for `Textarea` that adds an AI assist button.
 *
 * The button opens a small menu of rewriting actions (improve, shorten,
 * professional tone, ...) plus a free-form instruction. The chosen action
 * sends the current text and the instruction to `/api/ai/transform`, then
 * replaces the field contents with the result. An Undo button restores the
 * previous text.
 */
export function AiTextarea({
  value,
  onValueChange,
  aiContext,
  aiHint,
  className,
  disabled,
  ...textareaProps
}: AiTextareaProps) {
  const context = AI_CONTEXTS[aiContext];
  const customInstructionId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [pendingActionId, setPendingActionId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [customInstruction, setCustomInstruction] = useState("");
  const [previousText, setPreviousText] = useState<string | null>(
    null,
  );

  const isBusy = pendingActionId !== null;
  const actions = getAiActions(aiContext, value);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener(
        "pointerdown",
        handlePointerDown,
      );
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const runTransform = async (
    actionId: string,
    instruction: string,
  ) => {
    if (isBusy || !instruction.trim()) {
      return;
    }

    setError(null);
    setPendingActionId(actionId);

    try {
      const result = await transformText({
        text: value,
        context: context.field,
        instruction,
        hint: aiHint,
      });

      setPreviousText(value);
      onValueChange(result.text);
      setIsOpen(false);
      setCustomInstruction("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The AI assistant failed. Please try again.",
      );
    } finally {
      setPendingActionId(null);
    }
  };

  const applyCustomInstruction = () => {
    void runTransform("custom", customInstruction.trim());
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative mb-1.5 flex items-center justify-end gap-1">
        {previousText !== null && !isBusy && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              onValueChange(previousText);
              setPreviousText(null);
            }}
          >
            <Undo2 />
            Undo
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="xs"
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label={`Open AI writing assistant for ${context.label.toLowerCase()}`}
          disabled={disabled || isBusy}
          onClick={() => {
            setError(null);
            setIsOpen((open) => !open);
          }}
        >
          {isBusy ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Sparkles />
          )}

          {isBusy ? "Rewriting..." : "AI assist"}
        </Button>

        {isOpen && (
          <div
            role="dialog"
            aria-label={`AI writing assistant for ${context.label.toLowerCase()}`}
            className="absolute right-0 top-full z-30 mt-1.5 max-h-[70vh] w-full max-w-80 overflow-y-auto rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium">
                  AI assist
                </p>

                <p className="mt-0.5 text-xs text-muted-foreground">
                  Improve this {context.label.toLowerCase()}.
                </p>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Close AI assistant"
                onClick={() => setIsOpen(false)}
              >
                <X />
              </Button>
            </div>

            <div className="mt-3 space-y-0.5">
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    void runTransform(
                      action.id,
                      action.instruction,
                    )
                  }
                  className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {pendingActionId === action.id && (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    )}

                    {action.label}
                  </span>

                  <span className="text-xs text-muted-foreground">
                    {action.description}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-1.5 border-t pt-3">
              <Label
                htmlFor={customInstructionId}
                className="text-xs"
              >
                Custom instruction
              </Label>

              <div className="flex items-center gap-1.5">
                <Input
                  id={customInstructionId}
                  value={customInstruction}
                  onChange={(event) =>
                    setCustomInstruction(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      applyCustomInstruction();
                    }
                  }}
                  placeholder="e.g. Make it friendlier"
                  className="h-8 rounded-lg text-xs"
                  disabled={isBusy}
                />

                <Button
                  type="button"
                  size="sm"
                  onClick={applyCustomInstruction}
                  disabled={
                    isBusy || !customInstruction.trim()
                  }
                >
                  Apply
                </Button>
              </div>
            </div>

            <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
              The current text is sent to Google Gemini.
              Review the result before saving.
            </p>
          </div>
        )}
      </div>

      <Textarea
        value={value}
        onChange={(event) =>
          onValueChange(event.target.value)
        }
        className={className}
        disabled={disabled}
        {...textareaProps}
      />

      {error && (
        <p className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
