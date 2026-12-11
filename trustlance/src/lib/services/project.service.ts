// src/services/project.service.ts

import type { Address, Hash } from "viem";

import { supabase } from "../supabase/client";
import type { Tables } from "../supabase/types";

import { blockchainService } from "./blockchain.service";

type Project = Tables<"projects">;
type ProjectStatus = Project["status"];

const PROJECT_STATUS_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
    draft: ["open", "cancelled"],
    open: ["in_progress", "cancelled"],
    in_progress: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
};

export type CreateProjectData = {
    title: string;
    description: string;
    budget: number;
    deadline?: string;
};

export type FundProjectData = {
    amounts: bigint[];
    descriptions: string[];
};

export class ProjectService {

    // ============================================================
    // PROJECTS
    // ============================================================

    async createProject(
        companyId: string,
        projectData: CreateProjectData,
    ): Promise<Project> {
        const title = projectData.title.trim();
        const description = projectData.description.trim();

        if (!title || !description) {
            throw new Error("Project title and description are required");
        }

        if (!Number.isFinite(projectData.budget) || projectData.budget <= 0) {
            throw new Error("Project budget must be greater than zero");
        }

        if (projectData.deadline) {
            const deadline = new Date(`${projectData.deadline}T23:59:59`);

            if (Number.isNaN(deadline.getTime()) || deadline < new Date()) {
                throw new Error("Project deadline must be today or later");
            }
        }

        // --------------------------------------------------------
        // 1. Create blockchain escrow FIRST
        // --------------------------------------------------------
        let escrowAddress: Address;

        try {
            escrowAddress = await blockchainService.createEscrow();
        } catch (error) {
            // Blockchain failed → don't touch the database
            throw error;
        }

        // --------------------------------------------------------
        // 2. Blockchain succeeded → create project in Supabase
        // --------------------------------------------------------
        const {
            data: project,
            error,
        } = await supabase
            .from("projects")
            .insert({
                company_id: companyId,
                title,
                description,
                budget: projectData.budget,
                deadline: projectData.deadline,
                escrow_address: escrowAddress,
                status: "open",
            })
            .select()
            .single();

        if (error) {
            throw error;
        }

        return project;
    }


    async getAllProjects(): Promise<Project[]> {

        const {
            data,
            error,
        } = await supabase
            .from("projects")
            .select("*, company_profiles(company_name)")
            // Include cancelled (and other visible statuses) so projects remain visible in the UI.
            .in("status", ["open", "in_progress", "completed", "cancelled"])
            .order("created_at", {
                ascending: false,
            });

        if (error) {
            throw error;
        }

        return data || [];
    }


    async getProjectById(projectId: string): Promise<Project> {
        const { data, error } = await supabase
            .from("projects")
            .select("*, company_profiles(company_name)")
            .eq("id", projectId)
            .single();

        if (error) {
            throw error;
        }

        return data;
    }


    async getCompanyProjects(
        companyId: string,
    ): Promise<Project[]> {

        const {
            data,
            error,
        } = await supabase
            .from("projects")
            .select("*")
            .eq("company_id", companyId)
            .order("created_at", {
                ascending: false,
            });

        if (error) {
            throw error;
        }

        return data || [];
    }

    async updateProjectStatus(
        projectId: string,
        status: ProjectStatus,
    ): Promise<Project> {
        const project = await this.getProjectById(projectId);

        if (project.status === status) {
            return project;
        }

        const allowedTransitions = PROJECT_STATUS_TRANSITIONS[project.status] ?? [];
        if (!allowedTransitions.includes(status)) {
            throw new Error(
                `Invalid project status transition: ${project.status} -> ${status}`,
            );
        }

        const { data, error } = await supabase
            .from("projects")
            .update({
                status,
                updated_at: new Date().toISOString(),
            })
            .eq("id", projectId)
            .select("*, company_profiles(company_name)")
            .single();

        if (error) {
            throw error;
        }

        return data;
    }

    private async transitionProjectStatus(
        projectId: string,
        status: ProjectStatus,
    ): Promise<Project | null> {
        const project = await this.getProjectById(projectId);

        if (project.status === status) {
            return project;
        }

        const allowedTransitions = PROJECT_STATUS_TRANSITIONS[project.status] ?? [];
        if (!allowedTransitions.includes(status)) {
            return null;
        }

        return this.updateProjectStatus(projectId, status);
    }

    // GET PROJECT FREELANCER
    async getProjectFreelancer(projectId: string) {
        const { data, error } = await supabase
            .from("applications")
            .select(`
            freelancer_id,
            freelancer_profiles!inner(
                profile_id,
                headline,
                profiles!inner(
                    wallet_address,
                    display_name,
                    avatar_url
                )
            )
        `)
            .eq("project_id", projectId)
            .eq("status", "accepted")
            .maybeSingle();

        if (error) {
            throw error;
        }

        return data;
    }


    // ============================================================
    // BLOCKCHAIN PROJECT
    // ============================================================

    async getProjectEscrow(
        projectId: string,
    ): Promise<Address> {

        const project =
            await this.getProjectById(projectId);

        if (!project.escrow_address) {
            throw new Error(
                "Project does not have a blockchain escrow",
            );
        }

        return project.escrow_address as Address;
    }


    async getProjectBlockchainStatus(
        projectId: string,
    ) {

        const escrowAddress =
            await this.getProjectEscrow(projectId);

        return blockchainService.getEscrowStatus(
            escrowAddress,
        );
    }


    // ============================================================
    // FUND PROJECT
    // ============================================================

    async fundProject(
        projectId: string,
        freelancerWallet: Address,
        milestoneData: FundProjectData,
    ): Promise<{
        fundTransaction: Hash;
        awardTransaction: Hash;
    }> {

        const escrowAddress =
            await this.getProjectEscrow(projectId);

        // --------------------------------------------------------
        // Verify the connected wallet is the escrow client
        // --------------------------------------------------------

        const connectedAddress =
            await blockchainService.getConnectedAddress();

        const escrowStatus =
            await blockchainService.getEscrowStatus(
                escrowAddress,
            );

        if (
            connectedAddress.toLowerCase() !==
            escrowStatus.client.toLowerCase()
        ) {
            throw new Error(
                "Connected wallet is not the escrow client",
            );
        }

        if (escrowStatus.funded) {
            throw new Error(
                "Escrow has already been funded",
            );
        }

        if (escrowStatus.cancelled) {
            throw new Error("Escrow has been cancelled");
        }

        if (
            milestoneData.amounts.length === 0 ||
            milestoneData.amounts.length !== milestoneData.descriptions.length
        ) {
            throw new Error("At least one complete milestone is required");
        }

        if (
            milestoneData.amounts.some((amount) => amount <= 0n) ||
            milestoneData.descriptions.some((description) => !description.trim())
        ) {
            throw new Error("Every milestone needs a positive amount and description");
        }

        // --------------------------------------------------------
        // Calculate total ETH
        // --------------------------------------------------------

        const totalValue =
            milestoneData.amounts.reduce(
                (total, amount) => total + amount,
                0n,
            );

        if (totalValue <= 0n) {
            throw new Error(
                "Project funding amount must be greater than zero",
            );
        }

        // --------------------------------------------------------
        // 1. Fund escrow
        // --------------------------------------------------------

        const fundTransaction =
            await blockchainService.fundEscrow(
                escrowAddress,
                milestoneData.amounts,
                milestoneData.descriptions,
                totalValue,
            );

        // Wait until funding is confirmed before awarding.
        await blockchainService.waitForTransaction(
            fundTransaction,
        );

        // --------------------------------------------------------
        // 2. Award freelancer
        // --------------------------------------------------------

        const awardTransaction =
            await blockchainService.awardFreelancer(
                escrowAddress,
                freelancerWallet,
            );

        await blockchainService.waitForTransaction(
            awardTransaction,
        );

        // Funding + award means work can begin, so move the project into progress.
        await this.transitionProjectStatus(projectId, "in_progress");

        return {
            fundTransaction,
            awardTransaction,
        };
    }





    // ============================================================
    // STATUS SYNC / COMPLETION
    // ============================================================

    /**
     * Derives and applies the project status from on-chain escrow state.
     * - cancelled on-chain => cancelled
     * - funded and not cancelled => in_progress (unless already completed)
     * - funded, not cancelled, and all milestones approved/paid => completed
     *
     * This is safe to call repeatedly; invalid/no-op transitions are ignored.
     */
    async syncProjectStatus(projectId: string): Promise<Project> {
        const project = await this.getProjectById(projectId);
        const escrowAddress = project.escrow_address as Address | null;

        if (!escrowAddress) {
            // No escrow means nothing on-chain to derive from.
            return project;
        }

        const escrowStatus = await blockchainService.getEscrowStatus(escrowAddress);

        if (escrowStatus.cancelled) {
            return (await this.transitionProjectStatus(projectId, "cancelled")) ?? (await this.getProjectById(projectId));
        }

        if (!escrowStatus.funded) {
            return project;
        }

        // Funded escrow means the project is at least in progress.
        let current = project;
        if (current.status === "open") {
            current = (await this.transitionProjectStatus(projectId, "in_progress")) ?? current;
        }

        const milestoneCount = await blockchainService.getMilestoneCount(escrowAddress);
        if (milestoneCount === 0n) {
            return current;
        }

        let allApproved = true;
        for (let index = 0n; index < milestoneCount; index++) {
            const milestone = await blockchainService.getMilestone(escrowAddress, index);
            const status = Number(milestone[2]);
            // MilestoneStatus: Pending=0, Submitted=1, Approved=2, Rejected=3, Disputed=4, Paid=5, Refunded=6
            // "Approved" on-chain is immediately followed by Paid in the contract; treat both as approved.
            const isApproved = status === 2 || status === 5;
            if (!isApproved) {
                allApproved = false;
                break;
            }
        }

        if (allApproved) {
            return (await this.transitionProjectStatus(projectId, "completed")) ?? (await this.getProjectById(projectId));
        }

        return current;
    }

    async syncProjectStatusByEscrowAddress(escrowAddress: Address): Promise<Project | null> {
        const { data, error } = await supabase
            .from("projects")
            .select("id")
            .eq("escrow_address", escrowAddress)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!data?.id) {
            return null;
        }

        return this.syncProjectStatus(data.id);
    }

    // ============================================================
    // CANCELLATION
    // ============================================================

    async requestCancellation(
        projectId: string,
    ): Promise<Hash> {

        const escrowAddress =
            await this.getProjectEscrow(projectId);

        const hash = await blockchainService.requestCancellation(
            escrowAddress,
        );

        // Mutual cancellation refunds immediately when the second party confirms.
        // Wait for confirmation, then sync status from chain (may become cancelled).
        await blockchainService.waitForTransaction(hash);
        try {
            await this.syncProjectStatus(projectId);
        } catch {
            // Status sync is best-effort; the on-chain cancellation already succeeded.
        }

        return hash;
    }


    async cancelProjectBeforeAward(
        projectId: string,
    ): Promise<Hash> {

        const escrowAddress =
            await this.getProjectEscrow(projectId);

        const hash = await blockchainService.cancelProjectBeforeAward(
            escrowAddress,
        );

        await blockchainService.waitForTransaction(hash);
        await this.transitionProjectStatus(projectId, "cancelled");

        return hash;
    }
}


export const projectService =
    new ProjectService();