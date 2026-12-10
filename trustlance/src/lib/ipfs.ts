/**
 * Client for the local Helia IPFS node in `scripts/ipfs-node.mjs`.
 *
 * Milestone proof documents are uploaded here instead of asking the
 * freelancer to paste an external link. Only the resulting CID is written
 * to the escrow contract.
 */

const DEFAULT_IPFS_API_URL = "http://127.0.0.1:8787";

export const IPFS_API_URL = (
    (import.meta.env.VITE_IPFS_API_URL as string | undefined) ??
    DEFAULT_IPFS_API_URL
).replace(/\/+$/, "");

export const MAX_PROOF_FILE_BYTES = 25 * 1024 * 1024;

export const PROOF_FILE_ACCEPT = [
    ".pdf",
    ".doc",
    ".docx",
    ".txt",
    ".md",
    ".csv",
    ".json",
    ".zip",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
].join(",");

export type IpfsUpload = {
    cid: string;
    name: string;
    type: string;
    size: number;
    uploadedAt: string;
};

export type UploadProgressHandler = (
    loaded: number,
    total: number,
) => void;

export type UploadFileOptions = {
    onProgress?: UploadProgressHandler;
    signal?: AbortSignal;
};

export function ipfsContentUrl(cid: string): string {
    return `${IPFS_API_URL}/api/v1/cat/${encodeURIComponent(cid)}`;
}

export function formatFileSize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function uploadFileToIpfs(
    file: File,
    options: UploadFileOptions = {},
): Promise<IpfsUpload> {
    const { onProgress, signal } = options;

    return new Promise<IpfsUpload>((resolve, reject) => {
        if (file.size > MAX_PROOF_FILE_BYTES) {
            reject(
                new Error(
                    `"${file.name}" is ${formatFileSize(
                        file.size,
                    )}. The limit is ${formatFileSize(
                        MAX_PROOF_FILE_BYTES,
                    )}.`,
                ),
            );
            return;
        }

        const params = new URLSearchParams({
            filename: file.name,
            type: file.type || "application/octet-stream",
        });

        const request = new XMLHttpRequest();

        request.open(
            "POST",
            `${IPFS_API_URL}/api/v1/add?${params.toString()}`,
        );
        request.setRequestHeader(
            "Content-Type",
            "application/octet-stream",
        );
        request.responseType = "text";

        const abortRequest = () => request.abort();
        signal?.addEventListener("abort", abortRequest, {
            once: true,
        });

        const cleanup = () =>
            signal?.removeEventListener("abort", abortRequest);

        request.upload.onprogress = (event) => {
            if (event.lengthComputable) {
                onProgress?.(event.loaded, event.total);
            }
        };

        request.onload = () => {
            cleanup();

            const payload = parseJson(request.responseText);

            if (request.status >= 200 && request.status < 300) {
                if (isIpfsUpload(payload)) {
                    resolve(payload);
                    return;
                }

                reject(
                    new Error(
                        "The local IPFS node returned an unexpected response.",
                    ),
                );
                return;
            }

            reject(
                new Error(
                    readErrorMessage(payload) ??
                        `IPFS upload failed (HTTP ${request.status}).`,
                ),
            );
        };

        request.onerror = () => {
            cleanup();
            reject(
                new Error(
                    `Could not reach the local IPFS node at ${IPFS_API_URL}. Start it with "pnpm ipfs" in the trustlance folder.`,
                ),
            );
        };

        request.onabort = () => {
            cleanup();
            reject(
                new DOMException(
                    "Upload cancelled.",
                    "AbortError",
                ),
            );
        };

        request.send(file);
    });
}

export async function fetchIpfsFileInfo(
    cid: string,
): Promise<IpfsUpload | null> {
    try {
        const response = await fetch(
            `${IPFS_API_URL}/api/v1/info/${encodeURIComponent(cid)}`,
        );

        if (!response.ok) {
            return null;
        }

        const payload: unknown = await response.json();

        return isIpfsUpload(payload) ? payload : null;
    } catch {
        return null;
    }
}

function parseJson(value: string): unknown {
    try {
        return JSON.parse(value) as unknown;
    } catch {
        return null;
    }
}

function readErrorMessage(value: unknown): string | null {
    if (typeof value !== "object" || value === null) {
        return null;
    }

    const error = (value as Record<string, unknown>).error;

    return typeof error === "string" ? error : null;
}

function isIpfsUpload(value: unknown): value is IpfsUpload {
    if (typeof value !== "object" || value === null) {
        return false;
    }

    const record = value as Record<string, unknown>;

    return (
        typeof record.cid === "string" &&
        typeof record.name === "string" &&
        typeof record.type === "string" &&
        typeof record.size === "number" &&
        typeof record.uploadedAt === "string"
    );
}
