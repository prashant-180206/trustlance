/**
 * Small dependency-free PDF writer used by the in-app proof document editor.
 *
 * It supports the subset of PDF needed for composing a deliverable:
 * multiple pages, wrapped text with the built-in Helvetica fonts and JPEG
 * images. Images are normalised to JPEG in the browser before reaching this
 * module, so the writer only has to embed `DCTDecode` streams.
 */

export const PDF_PAGE_SIZES = {
    a4: { label: "A4", width: 595.28, height: 841.89 },
    letter: { label: "US Letter", width: 612, height: 792 },
} as const;

export type PdfPageSizeId = keyof typeof PDF_PAGE_SIZES;

export type PdfTextAlign = "left" | "center" | "right";

export type PdfTextBlock = {
    id: string;
    type: "text";
    x: number;
    y: number;
    width: number;
    text: string;
    fontSize: number;
    bold: boolean;
    color: string;
    align: PdfTextAlign;
};

export type PdfImageBlock = {
    id: string;
    type: "image";
    x: number;
    y: number;
    width: number;
    height: number;
    dataUrl: string;
    name: string;
};

export type PdfBlock = PdfTextBlock | PdfImageBlock;

export type PdfDocumentPage = {
    id: string;
    blocks: PdfBlock[];
};

export type PdfDocumentModel = {
    title: string;
    pageSize: PdfPageSizeId;
    pages: PdfDocumentPage[];
};

type PdfObject = {
    dict: string;
    stream?: Uint8Array;
};

type ResolvedImage = {
    name: string;
    bytes: Uint8Array;
    width: number;
    height: number;
};

type MeasureText = (
    text: string,
    fontSize: number,
    bold: boolean,
) => number;

export async function buildPdf(
    model: PdfDocumentModel,
): Promise<Uint8Array> {
    const size = PDF_PAGE_SIZES[model.pageSize];
    const measure = createTextMeasurer();

    const images = new Map<string, ResolvedImage>();
    const imageNames = new Map<string, string>();

    for (const page of model.pages) {
        for (const block of page.blocks) {
            if (
                block.type !== "image" ||
                images.has(block.dataUrl)
            ) {
                continue;
            }

            const bytes = dataUrlToBytes(block.dataUrl);
            const dimensions = readJpegSize(bytes);

            const name = `Im${images.size}`;

            images.set(block.dataUrl, {
                name,
                bytes,
                width: dimensions.width,
                height: dimensions.height,
            });
            imageNames.set(block.dataUrl, name);
        }
    }

    const imageList = [...images.values()];

    /*
     * Fixed object ids:
     *   1 catalog, 2 pages tree, 3 info, 4 Helvetica, 5 Helvetica-Bold.
     * Images follow, then every page contributes a page object and a
     * content stream object.
     */
    const firstPageId = 6 + imageList.length;
    const pageIds = model.pages.map(
        (_, index) => firstPageId + index * 2,
    );
    const contentIds = model.pages.map(
        (_, index) => firstPageId + index * 2 + 1,
    );

    const objects: PdfObject[] = [];

    objects.push({
        dict: "<< /Type /Catalog /Pages 2 0 R >>",
    });

    objects.push({
        dict: `<< /Type /Pages /Kids [${pageIds
            .map((id) => `${id} 0 R`)
            .join(" ")}] /Count ${pageIds.length} >>`,
    });

    objects.push({
        dict: `<< /Title (${escapePdfText(
            model.title || "Proof document",
        )}) /Producer (TrustLance Proof Editor) >>`,
    });

    objects.push({
        dict: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    });

    objects.push({
        dict: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    });

    for (const image of imageList) {
        objects.push({
            dict: `<< /Type /XObject /Subtype /Image /Width ${
                image.width
            } /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${
                image.bytes.length
            } >>`,
            stream: image.bytes,
        });
    }

    const imageResources = imageList
        .map((image) => {
            const id = 6 + imageList.indexOf(image);

            return `/${image.name} ${id} 0 R`;
        })
        .join(" ");

    model.pages.forEach((page, index) => {
        const imageNamesForPage = new Map<string, string>();

        for (const block of page.blocks) {
            if (block.type !== "image") {
                continue;
            }

            const name = imageNames.get(block.dataUrl);

            if (name) {
                imageNamesForPage.set(block.dataUrl, name);
            }
        }

        const content = buildPageContent(
            page,
            size,
            imageNamesForPage,
            measure,
        );
        const contentBytes = latin1(content);

        objects.push({
            dict: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${round(
                size.width,
            )} ${round(
                size.height,
            )}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << ${imageResources} >> >> /Contents ${
                contentIds[index]
            } 0 R >>`,
        });

        objects.push({
            dict: `<< /Length ${contentBytes.length} >>`,
            stream: contentBytes,
        });
    });

    return serializePdf(objects);
}

function buildPageContent(
    page: PdfDocumentPage,
    size: { width: number; height: number },
    imageNames: Map<string, string>,
    measure: MeasureText,
): string {
    const commands: string[] = [];

    for (const block of page.blocks) {
        if (block.type === "text") {
            if (!block.text.trim()) {
                continue;
            }

            const lines = wrapText(
                block.text,
                block.width,
                block.fontSize,
                block.bold,
                measure,
            );
            const font = block.bold ? "/F2" : "/F1";
            const color = hexToRgb(block.color);
            const lineHeight = block.fontSize * 1.35;

            lines.forEach((line, index) => {
                if (!line) {
                    return;
                }

                const width = measure(
                    line,
                    block.fontSize,
                    block.bold,
                );

                let x = block.x;

                if (block.align === "center") {
                    x += (block.width - width) / 2;
                } else if (block.align === "right") {
                    x += block.width - width;
                }

                const y =
                    size.height -
                    block.y -
                    block.fontSize * 0.82 -
                    index * lineHeight;

                commands.push(
                    `BT ${color.r} ${color.g} ${color.b} rg ${font} ${
                        block.fontSize
                    } Tf 1 0 0 1 ${round(x)} ${round(
                        y,
                    )} Tm (${escapePdfText(line)}) Tj ET`,
                );
            });

            continue;
        }

        const name = imageNames.get(block.dataUrl);

        if (!name) {
            continue;
        }

        const y = size.height - block.y - block.height;

        commands.push(
            `q ${round(block.width)} 0 0 ${round(
                block.height,
            )} ${round(block.x)} ${round(y)} cm /${name} Do Q`,
        );
    }

    if (commands.length === 0) {
        return "\n";
    }

    return `${commands.join("\n")}\n`;
}

function createTextMeasurer(): MeasureText {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    return (text, fontSize, bold) => {
        if (!context) {
            return text.length * fontSize * 0.55;
        }

        context.font = `${
            bold ? "bold " : ""
        }${fontSize}px Helvetica, Arial, sans-serif`;

        return context.measureText(text).width;
    };
}

function wrapText(
    text: string,
    maxWidth: number,
    fontSize: number,
    bold: boolean,
    measure: MeasureText,
): string[] {
    const lines: string[] = [];
    const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");

    for (const paragraph of paragraphs) {
        if (!paragraph.trim()) {
            lines.push("");
            continue;
        }

        const words = paragraph.trim().split(/\s+/);
        let line = "";

        for (const word of words) {
            const candidate = line ? `${line} ${word}` : word;

            if (measure(candidate, fontSize, bold) <= maxWidth) {
                line = candidate;
                continue;
            }

            if (line) {
                lines.push(line);
                line = "";
            }

            if (measure(word, fontSize, bold) <= maxWidth) {
                line = word;
                continue;
            }

            let chunk = "";

            for (const character of word) {
                if (
                    chunk &&
                    measure(chunk + character, fontSize, bold) >
                        maxWidth
                ) {
                    lines.push(chunk);
                    chunk = "";
                }

                chunk += character;
            }

            line = chunk;
        }

        lines.push(line);
    }

    return lines;
}

function serializePdf(objects: PdfObject[]): Uint8Array {
    const chunks: Uint8Array[] = [
        latin1("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"),
    ];
    const offsets: number[] = [];

    let length = chunks[0].length;

    objects.forEach((object, index) => {
        const id = index + 1;

        offsets.push(length);

        const prefix = latin1(`${id} 0 obj\n${object.dict}\n`);

        chunks.push(prefix);
        length += prefix.length;

        if (object.stream) {
            const streamStart = latin1("stream\n");

            chunks.push(streamStart);
            length += streamStart.length;

            chunks.push(object.stream);
            length += object.stream.length;

            const streamEnd = latin1("\nendstream\n");

            chunks.push(streamEnd);
            length += streamEnd.length;
        }

        const suffix = latin1("endobj\n");

        chunks.push(suffix);
        length += suffix.length;
    });

    const xrefOffset = length;
    const xrefLines = [
        `xref\n0 ${objects.length + 1}\n`,
        "0000000000 65535 f \n",
    ];

    for (const offset of offsets) {
        xrefLines.push(
            `${offset.toString().padStart(10, "0")} 00000 n \n`,
        );
    }

    xrefLines.push(
        `trailer\n<< /Size ${
            objects.length + 1
        } /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
    );

    const tail = latin1(xrefLines.join(""));
    const buffer = new Uint8Array(length + tail.length);

    let cursor = 0;

    for (const chunk of [...chunks, tail]) {
        buffer.set(chunk, cursor);
        cursor += chunk.length;
    }

    return buffer;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
    const comma = dataUrl.indexOf(",");

    if (comma === -1) {
        throw new Error("Invalid image data.");
    }

    const metadata = dataUrl.slice(0, comma);
    const payload = dataUrl.slice(comma + 1);

    if (!metadata.includes(";base64")) {
        return latin1(decodeURIComponent(payload));
    }

    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }

    return bytes;
}

function readJpegSize(bytes: Uint8Array): {
    width: number;
    height: number;
} {
    let index = 2;

    while (index < bytes.length) {
        if (bytes[index] !== 0xff) {
            index += 1;
            continue;
        }

        const marker = bytes[index + 1];

        index += 2;

        if (
            marker === 0xd8 ||
            marker === 0xd9 ||
            (marker >= 0xd0 && marker <= 0xd7)
        ) {
            continue;
        }

        if (index + 1 >= bytes.length) {
            break;
        }

        const segmentLength =
            (bytes[index] << 8) | bytes[index + 1];

        const isStartOfFrame =
            marker >= 0xc0 &&
            marker <= 0xcf &&
            marker !== 0xc4 &&
            marker !== 0xc8 &&
            marker !== 0xcc;

        if (isStartOfFrame && index + 6 < bytes.length) {
            return {
                height:
                    (bytes[index + 3] << 8) |
                    bytes[index + 4],
                width:
                    (bytes[index + 5] << 8) |
                    bytes[index + 6],
            };
        }

        index += segmentLength;
    }

    throw new Error(
        "Could not read the image dimensions. Try a different image.",
    );
}

function hexToRgb(hex: string): {
    r: number;
    g: number;
    b: number;
} {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex);

    if (!match) {
        return { r: 0, g: 0, b: 0 };
    }

    const value = Number.parseInt(match[1], 16);

    return {
        r: round(((value >> 16) & 255) / 255),
        g: round(((value >> 8) & 255) / 255),
        b: round((value & 255) / 255),
    };
}

function escapePdfText(value: string): string {
    return toLatin1(value)
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)")
        .replace(/[\r\n]+/g, " ");
}

function toLatin1(value: string): string {
    return Array.from(value)
        .map((character) => {
            const code = character.codePointAt(0) ?? 0;

            switch (code) {
                case 0x2018:
                case 0x2019:
                    return "'";
                case 0x201c:
                case 0x201d:
                    return '"';
                case 0x2013:
                case 0x2014:
                    return "-";
                case 0x2026:
                    return "...";
                case 0x00a0:
                    return " ";
                default:
                    return code <= 255 ? character : "?";
            }
        })
        .join("");
}

function latin1(value: string): Uint8Array {
    const bytes = new Uint8Array(value.length);

    for (let index = 0; index < value.length; index += 1) {
        bytes[index] = value.charCodeAt(index) & 0xff;
    }

    return bytes;
}

function round(value: number): number {
    return Number(value.toFixed(3));
}
