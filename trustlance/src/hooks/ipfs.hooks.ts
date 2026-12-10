import { useQuery } from "@tanstack/react-query";

import { fetchIpfsFileInfo } from "../lib/ipfs";

export const ipfsKeys = {
    fileInfo: (cid: string) =>
        ["ipfs", "file-info", cid] as const,
};

/**
 * Reads the original file metadata (name, size, MIME type) of a CID from
 * the local Helia IPFS node. Returns `null` when the node is offline or the
 * CID was never added to it.
 */
export function useIpfsFileInfo(cid: string | undefined) {
    return useQuery({
        queryKey: ipfsKeys.fileInfo(cid ?? ""),
        queryFn: () => fetchIpfsFileInfo(cid as string),
        enabled: Boolean(cid),
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
    });
}
