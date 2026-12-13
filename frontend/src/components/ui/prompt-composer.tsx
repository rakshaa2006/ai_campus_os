"use client";

import * as React from "react";
import { gsap } from "gsap";
import { ArrowUp, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const DEFAULT_PROMPTS = [
  "What does the sample attendance policy say?",
  "Where can I find the exam schedule?",
  "What are the library hours during midterms?",
  "Which office handles a campus maintenance request?",
];

export interface PromptComposerProps {
  prompts?: string[];
  placeholder?: string;
  hint?: boolean;
  disabled?: boolean;
  maxLength?: number;
  onSubmit: (prompt: string) => void;
  className?: string;
}

function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = React.useState(false);

  React.useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mediaQuery.matches);
    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, []);

  return reducedMotion;
}

export default function PromptComposer({
  prompts = DEFAULT_PROMPTS,
  placeholder = "Ask about campus policies, resources, or services...",
  hint = true,
  disabled = false,
  maxLength = 500,
  onSubmit,
  className,
}: PromptComposerProps) {
  const [value, setValue] = React.useState("");
  const [focused, setFocused] = React.useState(false);
  const [typedPlaceholder, setTypedPlaceholder] = React.useState("");
  const reducedMotion = usePrefersReducedMotion();
  const sendButtonRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (focused || value || disabled || prompts.length === 0 || reducedMotion) return;

    let active = true;
    let promptIndex = 0;
    let characterIndex = 0;
    let deleting = false;
    let timeoutId = 0;

    const tick = () => {
      if (!active) return;
      const currentPrompt = prompts[promptIndex % prompts.length];
      if (deleting) {
        characterIndex = Math.max(0, characterIndex - 2);
        setTypedPlaceholder(currentPrompt.slice(0, characterIndex));
        if (characterIndex === 0) {
          deleting = false;
          promptIndex += 1;
          timeoutId = window.setTimeout(tick, 350);
          return;
        }
      } else {
        characterIndex = Math.min(currentPrompt.length, characterIndex + 1);
        setTypedPlaceholder(currentPrompt.slice(0, characterIndex));
        if (characterIndex === currentPrompt.length) {
          deleting = true;
          timeoutId = window.setTimeout(tick, 1800);
          return;
        }
      }
      timeoutId = window.setTimeout(tick, deleting ? 18 : 34);
    };

    timeoutId = window.setTimeout(tick, 500);
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [disabled, focused, prompts, reducedMotion, value]);

  React.useEffect(() => {
    const button = sendButtonRef.current;
    if (!button || !value.trim() || disabled || reducedMotion) return;
    const tween = gsap.to(button, {
      scale: 1.045,
      duration: 0.9,
      repeat: -1,
      yoyo: true,
      ease: "sine.inOut",
    });
    return () => {
      tween.kill();
    };
  }, [disabled, reducedMotion, value]);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = value.trim();
    if (!prompt || disabled) return;
    onSubmit(prompt);
    setValue("");
  };

  return (
    <form onSubmit={submit} className={`w-full ${className ?? ""}`} aria-label="Ask Campus Intelligence">
      <label htmlFor="assistant-question" className="sr-only">Your question</label>
      <div className={`border bg-background p-2 transition-colors ${focused ? "border-accent-foreground/60" : "border-input"}`}>
        <div className="relative">
          <Textarea
            id="assistant-question"
            value={value}
            maxLength={maxLength}
            onChange={(event) => {
              setValue(event.target.value);
              if (event.target.value) setTypedPlaceholder("");
            }}
            onFocus={() => {
              setFocused(true);
              setTypedPlaceholder("");
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={focused || value || disabled ? placeholder : reducedMotion ? prompts[0] ?? placeholder : typedPlaceholder || placeholder}
            aria-describedby="assistant-input-hint"
            className="min-h-16 max-h-36 resize-y border-0 bg-transparent px-3 py-3 text-sm shadow-none focus-visible:ring-0"
            disabled={disabled}
          />
        </div>
        <div className="flex items-center justify-between gap-3 px-2 pb-1 pt-2">
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <Sparkles className="size-3.5 text-accent-foreground" aria-hidden="true" />
            Approved campus sources
          </span>
          <Button
            ref={sendButtonRef}
            type="submit"
            size="icon-lg"
            className="size-9 shrink-0"
            aria-label="Send question"
            disabled={!value.trim() || disabled}
          >
            <ArrowUp className="size-5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {hint && (
        <p id="assistant-input-hint" className="mt-2 text-center text-[11px] text-muted-foreground">
          Enter to send · Shift+Enter for a new line
        </p>
      )}
    </form>
  );
}