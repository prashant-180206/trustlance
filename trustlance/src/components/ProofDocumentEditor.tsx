import {
    useEffect,
    useRef,
    useState,
    type ChangeEvent,
    type CSSProperties,
    type PointerEvent as ReactPointerEvent,
} from "react";
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    ArrowDown,
    ArrowUp,
    Bold,
    ChevronLeft,
    ChevronRight,
    ImagePlus,
    Plus,
    Trash2,
    Type,
    X,
} from "lucide-react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { AiTextarea } from "@/components/AiTextarea";
import {
    buildPdf,
    PDF_PAGE_SIZES,
    type PdfBlock,
    type PdfDocumentModel,
    type PdfImageBlock,
    type PdfPageSizeId,
    type PdfTextAlign,
    type PdfTextBlock,
} from "@/lib/pdf/document";

export type ProofDocumentAiContext = {
    projectTitle?: string;
    projectDescription?: string | null;
    projectBudget?: number | null;
    projectDeadline?: string | null;
    milestoneIndex?: number;
    milestoneDescription?: string | null;
    milestoneAmount?: string | null;
    milestoneStatus?: string | null;
};

type ProofDocumentEditorProps = {
    suggestedTitle?: string;
    aiContext?: ProofDocumentAiContext;
    onGenerate: (file: File) => void;
    onClose: () => void;
};

const PAGE_MARGIN = 48;
const DEFAULT_TEXT_SIZE = 12;
const EMPTY_TEXT_PLACEHOLDER =
    "Describe the work you completed, add notes, links, or supporting details...";

function truncate(value: string, maxLength: number): string {
    const trimmed = value.trim();

    return trimmed.length > maxLength
        ? `${trimmed.slice(0, maxLength - 1)}…`
        : trimmed;
}

function buildProofAiHint(
    context: ProofDocumentAiContext | undefined,
): string | undefined {
    if (!context) {
        return undefined;
    }

    const parts: string[] = [];

    if (context.projectTitle) {
        parts.push(`Project title: ${context.projectTitle}`);
    }

    if (context.projectDescription) {
        parts.push(
            `Project description: ${truncate(context.projectDescription, 600)}`,
        );
    }

    if (
        context.projectBudget !== null &&
        context.projectBudget !== undefined
    ) {
        parts.push(`Project budget: ${context.projectBudget} ETH`);
    }

    if (context.projectDeadline) {
        parts.push(`Project deadline: ${context.projectDeadline}`);
    }

    if (context.milestoneIndex !== undefined) {
        parts.push(`Milestone: ${context.milestoneIndex + 1}`);
    }

    if (context.milestoneDescription) {
        parts.push(
            `Milestone deliverable: ${truncate(
                context.milestoneDescription,
                400,
            )}`,
        );
    }

    if (context.milestoneAmount) {
        parts.push(`Milestone payment: ${context.milestoneAmount}`);
    }

    if (context.milestoneStatus) {
        parts.push(`Milestone status: ${context.milestoneStatus}`);
    }

    return parts.length > 0 ? parts.join("\n") : undefined;
}

export function ProofDocumentEditor({
    suggestedTitle,
    aiContext,
    onGenerate,
    onClose,
}: ProofDocumentEditorProps) {
    const [model, setModel] = useState<PdfDocumentModel>(() =>
        createInitialModel(suggestedTitle),
    );
    const [pageIndex, setPageIndex] = useState(0);
    const [selectedId, setSelectedId] = useState<string | null>(
        null,
    );
    const [previewWidth, setPreviewWidth] = useState(0);
    const [isGenerating, setIsGenerating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [imageError, setImageError] = useState<string | null>(
        null,
    );

    const previewRef = useRef<HTMLDivElement | null>(null);
    const imageInputRef = useRef<HTMLInputElement | null>(null);
    const dragRef = useRef<{
        blockId: string;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
    } | null>(null);

    const pageSize = PDF_PAGE_SIZES[model.pageSize];
    const page = model.pages[pageIndex] ?? model.pages[0];
    const selectedBlock =
        page.blocks.find((block) => block.id === selectedId) ??
        null;
    const scale = (previewWidth || 560) / pageSize.width;
    const proofAiHint = buildProofAiHint(aiContext);

    useEffect(() => {
        const node = previewRef.current;

        if (!node) {
            return;
        }

        const observer = new ResizeObserver((entries) => {
            setPreviewWidth(
                entries[0]?.contentRect.width ?? 0,
            );
        });

        observer.observe(node);

        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const previousOverflow = document.body.style.overflow;

        document.body.style.overflow = "hidden";

        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, []);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                onClose();
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose]);

    function updatePage(
        updater: (blocks: PdfBlock[]) => PdfBlock[],
    ) {
        setModel((previous) => ({
            ...previous,
            pages: previous.pages.map((currentPage, index) =>
                index === pageIndex
                    ? {
                          ...currentPage,
                          blocks: updater(currentPage.blocks),
                      }
                    : currentPage,
            ),
        }));
    }

    function replaceBlock(block: PdfBlock) {
        updatePage((blocks) =>
            blocks.map((current) =>
                current.id === block.id ? block : current,
            ),
        );
    }

    function removeBlock(id: string) {
        updatePage((blocks) =>
            blocks.filter((block) => block.id !== id),
        );
        setSelectedId(null);
    }

    function addTextBlock() {
        const width = pageSize.width - PAGE_MARGIN * 2;
        const block: PdfTextBlock = {
            id: createId(),
            type: "text",
            x: PAGE_MARGIN,
            y: Math.min(
                PAGE_MARGIN + 60 + page.blocks.length * 24,
                pageSize.height - PAGE_MARGIN - 80,
            ),
            width,
            text: "",
            fontSize: DEFAULT_TEXT_SIZE,
            bold: false,
            color: "#1f2937",
            align: "left",
        };

        updatePage((blocks) => [...blocks, block]);
        setSelectedId(block.id);
    }

    async function handleImageFileChange(
        event: ChangeEvent<HTMLInputElement>,
    ) {
        const file = event.target.files?.[0] ?? null;

        event.target.value = "";

        if (!file) {
            return;
        }

        setImageError(null);

        try {
            const image = await imageFileToDataUrl(file);
            const maxWidth = pageSize.width - PAGE_MARGIN * 2;
            const maxHeight =
                pageSize.height - PAGE_MARGIN * 2;

            let width = Math.min(maxWidth, 320);
            let height = width * (image.height / image.width);

            if (height > maxHeight) {
                height = maxHeight;
                width = height * (image.width / image.height);
            }

            const block: PdfImageBlock = {
                id: createId(),
                type: "image",
                x: PAGE_MARGIN,
                y: Math.min(
                    PAGE_MARGIN +
                        60 +
                        page.blocks.length * 24,
                    pageSize.height - PAGE_MARGIN - height,
                ),
                width,
                height,
                dataUrl: image.dataUrl,
                name: file.name,
            };

            updatePage((blocks) => [...blocks, block]);
            setSelectedId(block.id);
        } catch (uploadError) {
            setImageError(
                uploadError instanceof Error
                    ? uploadError.message
                    : "Could not load that image.",
            );
        }
    }

    function handleBlockPointerDown(
        event: ReactPointerEvent<HTMLDivElement>,
        block: PdfBlock,
    ) {
        if (event.button !== 0) {
            return;
        }

        event.stopPropagation();
        setSelectedId(block.id);

        const target = event.currentTarget;

        target.setPointerCapture(event.pointerId);

        dragRef.current = {
            blockId: block.id,
            startX: event.clientX,
            startY: event.clientY,
            originX: block.x,
            originY: block.y,
        };
    }

    function handlePointerMove(
        event: ReactPointerEvent<HTMLDivElement>,
    ) {
        const drag = dragRef.current;

        if (!drag) {
            return;
        }

        const deltaX = (event.clientX - drag.startX) / scale;
        const deltaY = (event.clientY - drag.startY) / scale;

        setModel((previous) => ({
            ...previous,
            pages: previous.pages.map((currentPage, index) => {
                if (index !== pageIndex) {
                    return currentPage;
                }

                return {
                    ...currentPage,
                    blocks: currentPage.blocks.map((block) => {
                        if (block.id !== drag.blockId) {
                            return block;
                        }

                        const height =
                            block.type === "text"
                                ? block.fontSize * 1.35
                                : block.height;

                        return {
                            ...block,
                            x: clamp(
                                drag.originX + deltaX,
                                0,
                                Math.max(
                                    0,
                                    pageSize.width - block.width,
                                ),
                            ),
                            y: clamp(
                                drag.originY + deltaY,
                                0,
                                Math.max(
                                    0,
                                    pageSize.height - height,
                                ),
                            ),
                        } as PdfBlock;
                    }),
                };
            }),
        }));
    }

    function handlePointerUp() {
        dragRef.current = null;
    }

    function moveBlockLayer(
        id: string,
        direction: "forward" | "backward",
    ) {
        updatePage((blocks) => {
            const index = blocks.findIndex(
                (block) => block.id === id,
            );

            if (index === -1) {
                return blocks;
            }

            const target =
                direction === "forward" ? index + 1 : index - 1;

            if (target < 0 || target >= blocks.length) {
                return blocks;
            }

            const reordered = [...blocks];

            [reordered[index], reordered[target]] = [
                reordered[target],
                reordered[index],
            ];

            return reordered;
        });
    }

    function addPage() {
        setModel((previous) => ({
            ...previous,
            pages: [
                ...previous.pages,
                { id: createId(), blocks: [] },
            ],
        }));
        setPageIndex(model.pages.length);
        setSelectedId(null);
    }

    function removePage() {
        if (model.pages.length <= 1) {
            return;
        }

        setModel((previous) => ({
            ...previous,
            pages: previous.pages.filter(
                (_, index) => index !== pageIndex,
            ),
        }));
        setPageIndex((current) =>
            Math.max(0, Math.min(current, model.pages.length - 2)),
        );
        setSelectedId(null);
    }

    function changePageSize(nextSize: PdfPageSizeId) {
        const next = PDF_PAGE_SIZES[nextSize];

        setModel((previous) => ({
            ...previous,
            pageSize: nextSize,
            pages: previous.pages.map((currentPage) => ({
                ...currentPage,
                blocks: currentPage.blocks.map((block) =>
                    clampBlock(
                        block,
                        next.width,
                        next.height,
                    ),
                ),
            })),
        }));
        setSelectedId(null);
    }

    async function handleGenerate() {
        setIsGenerating(true);
        setError(null);

        try {
            const bytes = await buildPdf(model);
            const blob = new Blob([bytes as BlobPart], {
                type: "application/pdf",
            });
            const fileName = `${
                slugify(model.title) || "milestone-proof"
            }.pdf`;

            onGenerate(
                new File([blob], fileName, {
                    type: "application/pdf",
                }),
            );
        } catch (generateError) {
            setError(
                generateError instanceof Error
                    ? generateError.message
                    : "Could not generate the PDF document.",
            );
        } finally {
            setIsGenerating(false);
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Proof document editor"
        >
            <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl">
                {/* Header */}
                <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">
                            Proof document editor
                        </p>

                        <p className="text-xs text-muted-foreground">
                            Add text and images, then generate a
                            PDF and upload it as the deliverable.
                        </p>
                    </div>

                    <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={onClose}
                        aria-label="Close editor"
                    >
                        <X />
                    </Button>
                </div>

                {/* Toolbar */}
                <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 sm:px-5">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={addTextBlock}
                    >
                        <Type />
                        Add text
                    </Button>

                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                            imageInputRef.current?.click()
                        }
                    >
                        <ImagePlus />
                        Add image
                    </Button>

                    <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={handleImageFileChange}
                    />

                    <Separator
                        orientation="vertical"
                        className="mx-1 h-6"
                    />

                    <div className="flex items-center gap-1">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                                setPageIndex((current) =>
                                    Math.max(0, current - 1),
                                )
                            }
                            disabled={pageIndex === 0}
                            aria-label="Previous page"
                        >
                            <ChevronLeft />
                        </Button>

                        <span className="min-w-24 text-center text-xs text-muted-foreground">
                            Page {pageIndex + 1} of{" "}
                            {model.pages.length}
                        </span>

                        <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                                setPageIndex((current) =>
                                    Math.min(
                                        model.pages.length - 1,
                                        current + 1,
                                    ),
                                )
                            }
                            disabled={
                                pageIndex ===
                                model.pages.length - 1
                            }
                            aria-label="Next page"
                        >
                            <ChevronRight />
                        </Button>
                    </div>

                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={addPage}
                    >
                        <Plus />
                        Add page
                    </Button>

                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={removePage}
                        disabled={model.pages.length <= 1}
                    >
                        <Trash2 />
                        Delete page
                    </Button>
                </div>

                {/* Body */}
                <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px]">
                    {/* Canvas */}
                    <div className="min-h-0 overflow-auto bg-muted/40 p-4 sm:p-6">
                        <div
                            ref={previewRef}
                            className="mx-auto w-full max-w-150"
                        >
                            <div
                                className="relative mx-auto bg-white shadow-lg ring-1 ring-black/10"
                                style={{
                                    width: pageSize.width * scale,
                                    height:
                                        pageSize.height * scale,
                                }}
                                onPointerDown={() =>
                                    setSelectedId(null)
                                }
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerCancel={handlePointerUp}
                            >
                                {page.blocks.map((block) => (
                                    <EditableBlock
                                        key={block.id}
                                        block={block}
                                        scale={scale}
                                        selected={
                                            block.id ===
                                            selectedId
                                        }
                                        onPointerDown={
                                            handleBlockPointerDown
                                        }
                                    />
                                ))}

                                {page.blocks.length === 0 && (
                                    <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-black/25">
                                        Choose “Add text” or
                                        “Add image” to start
                                        building your proof
                                        document.
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Inspector */}
                    <div className="min-h-0 overflow-y-auto border-t p-4 lg:border-l lg:border-t-0">
                        <div className="space-y-5">
                            <div className="space-y-2">
                                <Label htmlFor="document-title">
                                    Document title
                                </Label>

                                <Input
                                    id="document-title"
                                    value={model.title}
                                    onChange={(event) =>
                                        setModel((previous) => ({
                                            ...previous,
                                            title: event.target
                                                .value,
                                        }))
                                    }
                                />
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="page-size">
                                    Page size
                                </Label>

                                <select
                                    id="page-size"
                                    value={model.pageSize}
                                    onChange={(event) =>
                                        changePageSize(
                                            event.target
                                                .value as PdfPageSizeId,
                                        )
                                    }
                                    className="h-9 w-full rounded-4xl border border-input bg-input/30 px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                >
                                    {Object.entries(
                                        PDF_PAGE_SIZES,
                                    ).map(
                                        ([id, size]) => (
                                            <option
                                                key={id}
                                                value={id}
                                            >
                                                {size.label}
                                            </option>
                                        ),
                                    )}
                                </select>
                            </div>

                            <Separator />

                            {selectedBlock ? (
                                <BlockInspector
                                    block={selectedBlock}
                                    aiHint={proofAiHint}
                                    pageWidth={pageSize.width}
                                    onChange={replaceBlock}
                                    onDelete={() =>
                                        removeBlock(
                                            selectedBlock.id,
                                        )
                                    }
                                    onLayerChange={(
                                        direction,
                                    ) =>
                                        moveBlockLayer(
                                            selectedBlock.id,
                                            direction,
                                        )
                                    }
                                />
                            ) : (
                                <div className="space-y-2 text-sm text-muted-foreground">
                                    <p className="font-medium text-foreground">
                                        Nothing selected
                                    </p>

                                    <p>
                                        Click a text box or image
                                        on the page to edit it.
                                        Drag it to reposition it.
                                    </p>

                                    <p>
                                        Images are converted to
                                        JPEG and embedded in the
                                        generated PDF.
                                    </p>
                                </div>
                            )}

                            {imageError && (
                                <p className="text-sm text-destructive">
                                    {imageError}
                                </p>
                            )}

                            {error && (
                                <p className="text-sm text-destructive">
                                    {error}
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
                    <p className="text-xs text-muted-foreground">
                        The generated file stays in your browser
                        until you upload it to IPFS.
                    </p>

                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            onClick={onClose}
                        >
                            Cancel
                        </Button>

                        <Button
                            onClick={handleGenerate}
                            disabled={isGenerating}
                        >
                            {isGenerating
                                ? "Generating PDF..."
                                : "Generate PDF"}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function EditableBlock({
    block,
    scale,
    selected,
    onPointerDown,
}: {
    block: PdfBlock;
    scale: number;
    selected: boolean;
    onPointerDown: (
        event: ReactPointerEvent<HTMLDivElement>,
        block: PdfBlock,
    ) => void;
}) {
    const style: CSSProperties = {
        left: block.x * scale,
        top: block.y * scale,
        width: block.width * scale,
    };

    if (block.type === "image") {
        style.height = block.height * scale;
    }

    return (
        <div
            className={cn(
                "absolute cursor-move touch-none select-none",
                selected &&
                    "z-10 outline-2 outline-offset-2 outline-primary",
            )}
            style={style}
            onPointerDown={(event) =>
                onPointerDown(event, block)
            }
        >
            {block.type === "text" ? (
                <div
                    style={{
                        color: block.color,
                        fontFamily:
                            "Helvetica, Arial, sans-serif",
                        fontSize: block.fontSize * scale,
                        fontWeight: block.bold ? 700 : 400,
                        lineHeight: 1.35,
                        minHeight:
                            block.fontSize * scale * 1.35,
                        overflowWrap: "break-word",
                        textAlign: block.align,
                        whiteSpace: "pre-wrap",
                    }}
                >
                    {block.text || (
                        <span className="text-black/25">
                            {EMPTY_TEXT_PLACEHOLDER}
                        </span>
                    )}
                </div>
            ) : (
                <img
                    src={block.dataUrl}
                    alt={block.name}
                    draggable={false}
                    className="pointer-events-none block h-full w-full"
                />
            )}
        </div>
    );
}

function BlockInspector({
    block,
    aiHint,
    pageWidth,
    onChange,
    onDelete,
    onLayerChange,
}: {
    block: PdfBlock;
    aiHint?: string;
    pageWidth: number;
    onChange: (block: PdfBlock) => void;
    onDelete: () => void;
    onLayerChange: (
        direction: "forward" | "backward",
    ) => void;
}) {
    if (block.type === "image") {
        const maxWidth = Math.max(40, pageWidth - block.x);
        const ratio = block.height / block.width;

        return (
            <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">Image</p>

                    <Button
                        variant="destructive"
                        size="icon-sm"
                        onClick={onDelete}
                        aria-label="Delete image"
                    >
                        <Trash2 />
                    </Button>
                </div>

                <p className="break-all text-xs text-muted-foreground">
                    {block.name}
                </p>

                <div className="space-y-2">
                    <Label htmlFor="image-width">
                        Width
                    </Label>

                    <input
                        id="image-width"
                        type="range"
                        min={40}
                        max={maxWidth}
                        step={1}
                        value={Math.min(block.width, maxWidth)}
                        onChange={(event) => {
                            const width = Math.min(
                                maxWidth,
                                Number(event.target.value),
                            );

                            onChange({
                                ...block,
                                width,
                                height: width * ratio,
                            });
                        }}
                        className="w-full accent-primary"
                    />
                </div>

                <LayerButtons onLayerChange={onLayerChange} />
            </div>
        );
    }

    const maxWidth = Math.max(80, pageWidth - block.x);

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Text</p>

                <Button
                    variant="destructive"
                    size="icon-sm"
                    onClick={onDelete}
                    aria-label="Delete text"
                >
                    <Trash2 />
                </Button>
            </div>

            <div className="space-y-2">
                <Label htmlFor="text-content">Content</Label>

                <AiTextarea
                    id="text-content"
                    value={block.text}
                    onValueChange={(text) =>
                        onChange({
                            ...block,
                            text,
                        })
                    }
                    aiContext="proof-document"
                    aiHint={aiHint}
                    placeholder={EMPTY_TEXT_PLACEHOLDER}
                    className="min-h-24"
                />
            </div>

            <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                    <Label htmlFor="text-size">Size</Label>

                    <Input
                        id="text-size"
                        type="number"
                        min={6}
                        max={72}
                        step={1}
                        value={block.fontSize}
                        onChange={(event) =>
                            onChange({
                                ...block,
                                fontSize: clamp(
                                    Number(
                                        event.target
                                            .value,
                                    ) || DEFAULT_TEXT_SIZE,
                                    6,
                                    72,
                                ),
                            })
                        }
                    />
                </div>

                <div className="space-y-2">
                    <Label htmlFor="text-color">Color</Label>

                    <input
                        id="text-color"
                        type="color"
                        value={block.color}
                        onChange={(event) =>
                            onChange({
                                ...block,
                                color: event.target.value,
                            })
                        }
                        className="h-9 w-full cursor-pointer rounded-md border border-input bg-input/30 p-1"
                    />
                </div>
            </div>

            <div className="space-y-2">
                <Label htmlFor="text-width">Text box width</Label>

                <input
                    id="text-width"
                    type="range"
                    min={80}
                    max={maxWidth}
                    step={1}
                    value={Math.min(block.width, maxWidth)}
                    onChange={(event) =>
                        onChange({
                            ...block,
                            width: Math.min(
                                maxWidth,
                                Number(event.target.value),
                            ),
                        })
                    }
                    className="w-full accent-primary"
                />
            </div>

            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                    <AlignButton
                        active={block.align === "left"}
                        onClick={() =>
                            onChange({
                                ...block,
                                align: "left" as PdfTextAlign,
                            })
                        }
                        label="Align left"
                    >
                        <AlignLeft />
                    </AlignButton>

                    <AlignButton
                        active={block.align === "center"}
                        onClick={() =>
                            onChange({
                                ...block,
                                align: "center" as PdfTextAlign,
                            })
                        }
                        label="Align center"
                    >
                        <AlignCenter />
                    </AlignButton>

                    <AlignButton
                        active={block.align === "right"}
                        onClick={() =>
                            onChange({
                                ...block,
                                align: "right" as PdfTextAlign,
                            })
                        }
                        label="Align right"
                    >
                        <AlignRight />
                    </AlignButton>
                </div>

                <Button
                    variant={block.bold ? "default" : "outline"}
                    size="icon-sm"
                    onClick={() =>
                        onChange({
                            ...block,
                            bold: !block.bold,
                        })
                    }
                    aria-label="Toggle bold"
                    aria-pressed={block.bold}
                >
                    <Bold />
                </Button>
            </div>

            <LayerButtons onLayerChange={onLayerChange} />
        </div>
    );
}

function AlignButton({
    active,
    onClick,
    label,
    children,
}: {
    active: boolean;
    onClick: () => void;
    label: string;
    children: React.ReactNode;
}) {
    return (
        <Button
            variant={active ? "default" : "outline"}
            size="icon-sm"
            onClick={onClick}
            aria-label={label}
            aria-pressed={active}
        >
            {children}
        </Button>
    );
}

function LayerButtons({
    onLayerChange,
}: {
    onLayerChange: (
        direction: "forward" | "backward",
    ) => void;
}) {
    return (
        <div className="flex items-center gap-2">
            <Button
                variant="outline"
                size="sm"
                onClick={() => onLayerChange("forward")}
            >
                <ArrowUp />
                Bring forward
            </Button>

            <Button
                variant="outline"
                size="sm"
                onClick={() => onLayerChange("backward")}
            >
                <ArrowDown />
                Send backward
            </Button>
        </div>
    );
}

function createInitialModel(
    suggestedTitle: string | undefined,
): PdfDocumentModel {
    const size = PDF_PAGE_SIZES.a4;
    const width = size.width - PAGE_MARGIN * 2;
    const title =
        suggestedTitle?.trim() || "Proof of work";

    return {
        title,
        pageSize: "a4",
        pages: [
            {
                id: createId(),
                blocks: [
                    {
                        id: createId(),
                        type: "text",
                        x: PAGE_MARGIN,
                        y: PAGE_MARGIN,
                        width,
                        text: title,
                        fontSize: 20,
                        bold: true,
                        color: "#111827",
                        align: "left",
                    },
                    {
                        id: createId(),
                        type: "text",
                        x: PAGE_MARGIN,
                        y: PAGE_MARGIN + 54,
                        width,
                        text: "",
                        fontSize: DEFAULT_TEXT_SIZE,
                        bold: false,
                        color: "#1f2937",
                        align: "left",
                    },
                ],
            },
        ],
    };
}

function clampBlock(
    block: PdfBlock,
    pageWidth: number,
    pageHeight: number,
): PdfBlock {
    if (block.type === "image") {
        let width = Math.min(block.width, pageWidth);
        let height = block.height * (width / block.width);

        if (height > pageHeight) {
            height = pageHeight;
            width = block.width * (height / block.height);
        }

        return {
            ...block,
            width,
            height,
            x: clamp(
                block.x,
                0,
                Math.max(0, pageWidth - width),
            ),
            y: clamp(
                block.y,
                0,
                Math.max(0, pageHeight - height),
            ),
        };
    }

    const width = Math.min(block.width, pageWidth);
    const height = block.fontSize * 1.35;

    return {
        ...block,
        width,
        x: clamp(block.x, 0, Math.max(0, pageWidth - width)),
        y: clamp(
            block.y,
            0,
            Math.max(0, pageHeight - height),
        ),
    };
}

function imageFileToDataUrl(
    file: File,
): Promise<{ dataUrl: string; width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const image = new Image();

        image.onload = () => {
            const maxDimension = 1600;
            const ratio = Math.min(
                1,
                maxDimension /
                    Math.max(
                        image.naturalWidth || 1,
                        image.naturalHeight || 1,
                    ),
            );
            const canvas = document.createElement("canvas");

            canvas.width = Math.max(
                1,
                Math.round((image.naturalWidth || 1) * ratio),
            );
            canvas.height = Math.max(
                1,
                Math.round((image.naturalHeight || 1) * ratio),
            );

            const context = canvas.getContext("2d");

            URL.revokeObjectURL(objectUrl);

            if (!context) {
                reject(
                    new Error(
                        "Your browser could not process that image.",
                    ),
                );
                return;
            }

            context.fillStyle = "#ffffff";
            context.fillRect(
                0,
                0,
                canvas.width,
                canvas.height,
            );
            context.drawImage(
                image,
                0,
                0,
                canvas.width,
                canvas.height,
            );

            resolve({
                dataUrl: canvas.toDataURL(
                    "image/jpeg",
                    0.9,
                ),
                width: canvas.width,
                height: canvas.height,
            });
        };

        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(
                new Error(
                    "Could not read that image. Try a PNG or JPEG file.",
                ),
            );
        };

        image.src = objectUrl;
    });
}

function createId(): string {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }

    return `block-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}`;
}

function slugify(value: string): string {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}
