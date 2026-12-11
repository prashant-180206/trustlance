/**
 * Client for the Gemini-powered writing assistant.
 *
 * The browser never sees `GEMINI_API_KEY`. Requests go to the local
 * `/api/ai/transform` endpoint provided by
 * `vite-plugins/ai-assistant.ts`, which talks to Gemini server-side.
 */

export const MAX_AI_TEXT_CHARS = 8_000;

export type AiTransformInput = {
    /** The current contents of the field. */
    text: string;

    /** What the field is, e.g. "project description". */
    context: string;

    /** What the AI should do with the text. */
    instruction: string;

    /** Optional extra context, e.g. the project title or budget. */
    hint?: string;
};

export type AiTransformResult = {
    text: string;
    model: string;
};

type AiTransformOptions = {
    signal?: AbortSignal;
};

export async function transformText(
    input: AiTransformInput,
    options: AiTransformOptions = {},
): Promise<AiTransformResult> {
    if (input.text.length > MAX_AI_TEXT_CHARS) {
        throw new Error(
            `This text is too long for the AI assistant. Shorten it to ${MAX_AI_TEXT_CHARS.toLocaleString()} characters or fewer.`,
        );
    }

    let response: Response;

    try {
        response = await fetch("/api/ai/transform", {
            method: "POST",
            headers: {
                "content-type": "application/json",
            },
            body: JSON.stringify(input),
            signal: options.signal,
        });
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
            throw error;
        }

        throw new Error(
            "Could not reach the AI assistant. Make sure the dev server is running and a Gemini API key is set in .env.local.",
            { cause: error },
        );
    }

    let payload: unknown = null;

    try {
        payload = await response.json();
    } catch {
        // The status-based message below is good enough when the body is
        // not JSON (for example a proxy error page).
    }

    if (!response.ok) {
        const message =
            isRecord(payload) && typeof payload.error === "string"
                ? payload.error
                : `The AI assistant request failed (${response.status}).`;

        throw new Error(message);
    }

    if (
        !isRecord(payload) ||
        typeof payload.text !== "string" ||
        !payload.text.trim()
    ) {
        throw new Error(
            "The AI assistant returned an empty result. Please try again.",
        );
    }

    return {
        text: payload.text,
        model:
            typeof payload.model === "string" ? payload.model : "",
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}
