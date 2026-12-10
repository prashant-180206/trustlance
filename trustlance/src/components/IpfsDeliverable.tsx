import { buttonVariants } from "@/components/ui/button";
import { useIpfsFileInfo } from "@/hooks/ipfs.hooks";
import {
    formatFileSize,
    IPFS_API_URL,
    ipfsContentUrl,
} from "@/lib/ipfs";
import { cn } from "cn";

type IpfsDeliverableProps = {
    cid: string;
};

/**
 * Renders a milestone proof document that lives on the local Helia IPFS
 * node: original file name, size, CID and a link to open it.
 */
export function IpfsDeliverable({ cid }: IpfsDeliverableProps) {
    const { data: fileInfo } = useIpfsFileInfo(cid);

    return (
        <div className="space-y-3">
            <div className="rounded-md border bg-muted/50 p-4">
                <p className="break-all text-sm font-medium">
                    {fileInfo?.name ?? "Milestone proof document"}
                </p>

                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                    {cid}
                </p>

                {fileInfo && (
                    <p className="mt-1 text-xs text-muted-foreground">
                        {fileInfo.type || "application/octet-stream"}
                        {" · "}
                        {formatFileSize(fileInfo.size)}
                    </p>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
                <a
                    href={ipfsContentUrl(cid)}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(
                        buttonVariants({
                            variant: "outline",
                            size: "sm",
                        }),
                    )}
                >
                    Open proof from local IPFS
                </a>

                <span className="break-all text-xs text-muted-foreground">
                    Served by the local Helia node at {IPFS_API_URL}.
                </span>
            </div>
        </div>
    );
}
