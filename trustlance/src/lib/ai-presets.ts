/**
 * Writing contexts and canned AI actions for the AI text assistant.
 *
 * Each action is a plain-English instruction the backend sends to Gemini
 * along with the current text. Keeping them here means the UI and the
 * prompt wording live in one place.
 */

export type AiContextId =
    | "company-description"
    | "freelancer-bio"
    | "freelancer-experience"
    | "milestone-deliverable"
    | "project-description"
    | "proof-document"
    | "proposal";

export type AiAction = {
    id: string;
    label: string;
    description: string;
    instruction: string;

    /** Draft actions only appear when the field is empty. */
    allowEmpty?: boolean;
};

export type AiContext = {
    label: string;

    /** Used in prompts, e.g. "Rewrite this project description…". */
    field: string;

    actions: AiAction[];
};

const IMPROVE: (field: string) => AiAction = (field) => ({
    id: "improve",
    label: "Improve writing",
    description: "Clearer, tighter wording",
    instruction: `Improve the writing of this ${field}. Fix grammar, awkward phrasing, and unclear sentences while keeping the meaning, the facts, and roughly the same length.`,
});

const PROFESSIONAL: (field: string) => AiAction = (field) => ({
    id: "professional",
    label: "More professional",
    description: "Confident, polished tone",
    instruction: `Rewrite this ${field} in a confident, professional tone suitable for a freelance marketplace. Keep it natural and specific, not corporate or generic.`,
});

const SHORTEN: (field: string) => AiAction = (field) => ({
    id: "shorten",
    label: "Make it concise",
    description: "Cut filler, keep the point",
    instruction: `Make this ${field} more concise. Cut filler, repetition, and vague phrasing while keeping every important detail. Aim for roughly half the current length.`,
});

const EXPAND: (field: string) => AiAction = (field) => ({
    id: "expand",
    label: "Add detail",
    description: "Elaborate on what is there",
    instruction: `Expand this ${field} with useful, relevant detail. Only elaborate on what is already there; never invent facts, numbers, employers, or promises.`,
});

const BULLETS: (field: string) => AiAction = (field) => ({
    id: "bullets",
    label: "Turn into a list",
    description: "Short, scannable bullets",
    instruction: `Reformat this ${field} as a short, scannable bullet list. Keep all important details and stay concise.`,
});

const PROOFREAD: (field: string) => AiAction = (field) => ({
    id: "proofread",
    label: "Fix grammar",
    description: "Spelling and punctuation only",
    instruction: `Proofread this ${field}. Only fix spelling, grammar, and punctuation; keep the wording, tone, and structure unchanged.`,
});

const QUANTIFY: (field: string) => AiAction = (field) => ({
    id: "quantify",
    label: "Add impact",
    description: "Focus on results, no invented numbers",
    instruction: `Make the achievements in this ${field} more concrete and results-focused. Use only details already present and never invent numbers, employers, or technologies.`,
});

const HIGHLIGHT_FIT: (field: string) => AiAction = (field) => ({
    id: "highlight-fit",
    label: "Highlight my fit",
    description: "Why this freelancer suits the project",
    instruction: `Rewrite this ${field} so it clearly explains why the freelancer is a strong fit for the project, highlighting relevant skills and a concrete approach to the work. Do not invent experience.`,
});

const ACCEPTANCE_CRITERIA: (field: string) => AiAction = (field) => ({
    id: "acceptance-criteria",
    label: "Clarify deliverables",
    description: "Testable acceptance criteria",
    instruction: `Rewrite this ${field} so it states one clear, testable deliverable with explicit acceptance criteria. Keep it short and unambiguous.`,
});

const ALIGN_WITH_MILESTONE: (field: string) => AiAction = (field) => ({
    id: "align-with-milestone",
    label: "Tie to the milestone",
    description: "Show how the deliverable was met",
    instruction: `Rewrite this ${field} so it clearly shows how the milestone deliverable was completed. Only use details present in the note or the provided project and milestone context; never invent facts, files, links, or numbers.`,
});

function draft(field: string, guidance: string): AiAction {
    return {
        id: "draft",
        label: "Write a draft",
        description: "Start from a blank page",
        allowEmpty: true,
        instruction: `Write a first draft of the ${field}. ${guidance} Do not invent specific facts, names, or numbers; use neutral wording instead.`,
    };
}

export const AI_CONTEXTS: Record<AiContextId, AiContext> = {
    "project-description": {
        label: "Project description",
        field: "project description for a freelance job post",
        actions: [
            IMPROVE("project description"),
            PROFESSIONAL("project description"),
            SHORTEN("project description"),
            EXPAND("project description"),
            BULLETS("project description"),
            PROOFREAD("project description"),
            draft(
                "project description for a freelance job post",
                "Cover the work to be done, expected deliverables, required skills, and any important requirements. Use 2-4 short paragraphs.",
            ),
        ],
    },

    proposal: {
        label: "Proposal",
        field: "freelancer proposal for a TrustLance project",
        actions: [
            IMPROVE("proposal"),
            PROFESSIONAL("proposal"),
            HIGHLIGHT_FIT("proposal"),
            SHORTEN("proposal"),
            PROOFREAD("proposal"),
            draft(
                "freelancer proposal for a TrustLance project",
                "Introduce the freelancer, explain relevant experience, outline a concrete approach to the work, and confirm availability. Write in first person.",
            ),
        ],
    },

    "company-description": {
        label: "Company description",
        field: "company profile description",
        actions: [
            IMPROVE("company description"),
            PROFESSIONAL("company description"),
            SHORTEN("company description"),
            EXPAND("company description"),
            PROOFREAD("company description"),
            draft(
                "company profile description",
                "Describe what the company does, its industry, the kind of work it hires freelancers for, and what makes it a good client. Keep it to 1-2 short paragraphs.",
            ),
        ],
    },

    "freelancer-bio": {
        label: "Bio",
        field: "freelancer profile bio",
        actions: [
            IMPROVE("bio"),
            PROFESSIONAL("bio"),
            SHORTEN("bio"),
            EXPAND("bio"),
            PROOFREAD("bio"),
            draft(
                "freelancer profile bio",
                "Describe the freelancer's skills, focus areas, and the type of work they enjoy. Write in first person, 2-3 short paragraphs.",
            ),
        ],
    },

    "freelancer-experience": {
        label: "Experience",
        field: "professional experience section of a freelancer profile",
        actions: [
            IMPROVE("experience section"),
            BULLETS("experience section"),
            QUANTIFY("experience section"),
            SHORTEN("experience section"),
            PROOFREAD("experience section"),
            draft(
                "professional experience section of a freelancer profile",
                "Summarise relevant experience as short bullet points. Use placeholders like [company] instead of inventing real names, and never invent metrics.",
            ),
        ],
    },

    "milestone-deliverable": {
        label: "Milestone deliverable",
        field: "milestone deliverable description for an escrow milestone",
        actions: [
            IMPROVE("milestone deliverable"),
            ACCEPTANCE_CRITERIA("milestone deliverable"),
            SHORTEN("milestone deliverable"),
            PROOFREAD("milestone deliverable"),
            draft(
                "milestone deliverable description for an escrow milestone",
                "State exactly what will be delivered and how completion can be checked. Keep it short and testable.",
            ),
        ],
    },

    "proof-document": {
        label: "Proof-of-work note",
        field: "milestone proof-of-work note",
        actions: [
            IMPROVE("proof-of-work note"),
            PROFESSIONAL("proof-of-work note"),
            ALIGN_WITH_MILESTONE("proof-of-work note"),
            BULLETS("proof-of-work note"),
            SHORTEN("proof-of-work note"),
            PROOFREAD("proof-of-work note"),
            draft(
                "milestone proof-of-work note",
                "Summarise the work completed for this milestone, what was delivered, and how it can be verified. Write in first person as the freelancer, using the project and milestone context.",
            ),
        ],
    },
};

export function getAiActions(
    contextId: AiContextId,
    currentText: string,
): AiAction[] {
    const context = AI_CONTEXTS[contextId];
    const isEmpty = currentText.trim().length === 0;

    return context.actions.filter((action) =>
        isEmpty ? action.allowEmpty === true : action.allowEmpty !== true,
    );
}
