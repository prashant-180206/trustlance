import {
    useMutation,
    useQuery,
    useQueryClient,
    type UseMutationResult,
    type UseQueryResult,
} from "@tanstack/react-query";

import type { Address, Hash } from "viem";

import { MilestoneService } from "../lib/services/milestone.service";
import { blockchainService } from "../lib/services/blockchain.service";
import { projectService } from "../lib/services/project.service";
import { projectKeys } from "./project.hooks";


// ============================================================
// QUERY KEYS
// ============================================================

export const milestoneKeys = {
    all: ["milestones"] as const,

    count: (projectAddress: Address) =>
        [
            ...milestoneKeys.all,
            "count",
            projectAddress,
        ] as const,

    list: (projectAddress: Address) =>
        [
            ...milestoneKeys.all,
            "list",
            projectAddress,
        ] as const,

    detail: (
        projectAddress: Address,
        index: bigint,
    ) =>
        [
            ...milestoneKeys.all,
            "detail",
            projectAddress,
            index.toString(),
        ] as const,
};


// ============================================================
// HELPERS
// ============================================================

function getMilestoneService(
    projectAddress: Address,
): MilestoneService {
    return new MilestoneService(projectAddress);
}

async function syncProjectStatusFromEscrow(
    queryClient: ReturnType<typeof useQueryClient>,
    projectAddress: Address,
) {
    try {
        const project =
            await projectService.syncProjectStatusByEscrowAddress(projectAddress);

        if (project) {
            queryClient.invalidateQueries({
                queryKey: projectKeys.detail(project.id),
            });
            queryClient.invalidateQueries({
                queryKey: projectKeys.lists(),
            });
            queryClient.invalidateQueries({
                queryKey: projectKeys.company(project.company_id),
            });
        } else {
            queryClient.invalidateQueries({
                queryKey: projectKeys.all,
            });
        }
    } catch {
        // Best-effort: on-chain milestone action already succeeded.
        queryClient.invalidateQueries({
            queryKey: projectKeys.all,
        });
    }
}


// ============================================================
// GET MILESTONE COUNT
// ============================================================

export function useMilestoneCount(
    projectAddress: Address | undefined,
): UseQueryResult<bigint, Error> {
    return useQuery({
        queryKey: projectAddress
            ? milestoneKeys.count(projectAddress)
            : [...milestoneKeys.all, "count", null],

        queryFn: () => {
            if (!projectAddress) {
                throw new Error(
                    "Project address is required",
                );
            }

            return getMilestoneService(
                projectAddress,
            ).getCount();
        },

        enabled: !!projectAddress,
    });
}


// ============================================================
// GET SINGLE MILESTONE
// ============================================================

export function useMilestone(
    projectAddress: Address | undefined,
    index: bigint | undefined,
): UseQueryResult<
    Awaited<
        ReturnType<MilestoneService["get"]>
    >,
    Error
> {
    return useQuery({
        queryKey:
            projectAddress !== undefined &&
            index !== undefined
                ? milestoneKeys.detail(
                      projectAddress,
                      index,
                  )
                : [
                      ...milestoneKeys.all,
                      "detail",
                      null,
                      null,
                  ],

        queryFn: () => {
            if (
                !projectAddress ||
                index === undefined
            ) {
                throw new Error(
                    "Project address and milestone index are required",
                );
            }

            return getMilestoneService(
                projectAddress,
            ).get(index);
        },

        enabled:
            !!projectAddress &&
            index !== undefined,
    });
}


// ============================================================
// GET ALL MILESTONES
// ============================================================

export function useMilestones(
    projectAddress: Address | undefined,
): UseQueryResult<
    Awaited<
        ReturnType<MilestoneService["getAll"]>
    >,
    Error
> {
    return useQuery({
        queryKey: projectAddress
            ? milestoneKeys.list(projectAddress)
            : [...milestoneKeys.all, "list", null],

        queryFn: () => {
            if (!projectAddress) {
                throw new Error(
                    "Project address is required",
                );
            }

            return getMilestoneService(
                projectAddress,
            ).getAll();
        },

        enabled: !!projectAddress,
    });
}


// ============================================================
// SUBMIT MILESTONE
// ============================================================

export type SubmitMilestoneVariables = {
    projectAddress: Address;
    index: bigint;
    cid: string;
};

export function useSubmitMilestone(): UseMutationResult<
    Hash,
    Error,
    SubmitMilestoneVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: ({
            projectAddress,
            index,
            cid,
        }) =>
            getMilestoneService(
                projectAddress,
            ).submit(index, cid),

        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });
        },
    });
}


// ============================================================
// APPROVE MILESTONE
// ============================================================

export type MilestoneActionVariables = {
    projectAddress: Address;
    index: bigint;
};

export function useApproveMilestone(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: async ({
            projectAddress,
            index,
        }) => {
            const hash = await getMilestoneService(
                projectAddress,
            ).approve(index);

            // Approval pays out on-chain; wait so status sync reads the updated milestone state.
            await blockchainService.waitForTransaction(hash);
            return hash;
        },

        onSuccess: async (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });

            // Mark project completed when all milestones are approved (paid).
            await syncProjectStatusFromEscrow(queryClient, variables.projectAddress);
        },
    });
}


// ============================================================
// AUTO APPROVE MILESTONE
// ============================================================

export function useAutoApproveMilestone(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: async ({
            projectAddress,
            index,
        }) => {
            const hash = await getMilestoneService(
                projectAddress,
            ).autoApprove(index);

            await blockchainService.waitForTransaction(hash);
            return hash;
        },

        onSuccess: async (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });

            await syncProjectStatusFromEscrow(queryClient, variables.projectAddress);
        },
    });
}


// ============================================================
// REJECT MILESTONE
// ============================================================

export function useRejectMilestone(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: ({
            projectAddress,
            index,
        }) =>
            getMilestoneService(
                projectAddress,
            ).reject(index),

        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });
        },
    });
}


// ============================================================
// RAISE DISPUTE
// ============================================================

export function useRaiseDispute(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: ({
            projectAddress,
            index,
        }) =>
            getMilestoneService(
                projectAddress,
            ).raiseDispute(index),

        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });
        },
    });
}


// ============================================================
// WITHDRAW REJECTION
// ============================================================

export function useWithdrawRejection(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: ({
            projectAddress,
            index,
        }) =>
            getMilestoneService(
                projectAddress,
            ).withdrawRejection(index),

        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });
        },
    });
}


// ============================================================
// ACCEPT REJECTION
// ============================================================

export function useAcceptRejection(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: async ({
            projectAddress,
            index,
        }) => {
            const hash = await getMilestoneService(
                projectAddress,
            ).acceptRejection(index);

            await blockchainService.waitForTransaction(hash);
            return hash;
        },

        onSuccess: async (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });

            // Accepting a rejection refunds the milestone; if all milestones are now resolved, mark completed.
            await syncProjectStatusFromEscrow(queryClient, variables.projectAddress);
        },
    });
}


// ============================================================
// AUTO RESOLVE DISPUTE
// ============================================================

export function useAutoResolveDispute(): UseMutationResult<
    Hash,
    Error,
    MilestoneActionVariables
> {
    const queryClient =
        useQueryClient();

    return useMutation({
        mutationFn: async ({
            projectAddress,
            index,
        }) => {
            const hash = await getMilestoneService(
                projectAddress,
            ).autoResolveDispute(index);

            await blockchainService.waitForTransaction(hash);
            return hash;
        },

        onSuccess: async (_, variables) => {
            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.list(
                        variables.projectAddress,
                    ),
            });

            queryClient.invalidateQueries({
                queryKey:
                    milestoneKeys.detail(
                        variables.projectAddress,
                        variables.index,
                    ),
            });

            // Auto-resolve refunds; sync so fully-resolved projects become completed.
            await syncProjectStatusFromEscrow(queryClient, variables.projectAddress);
        },
    });
}