/**
 * ============================================================================
 * UNIFIED AI & LLM DOMAIN ENGINE - PUBLIC BARREL
 *
 * Consolidates email classification prompt builders, heuristics, prefilters,
 * DOM/email cleaners, multi-cloud clients, local Ollama execution, and BYOK vault.
 * ============================================================================
 */

export * from "./provider.schema";
export * from "./vault";
export * from "./local-ollama";
export * from "./ollama-scheduler";
export * from "./client";
export * from "./dispatcher";
export * from "./classifier";
export * from "./prefilter";
export * from "./email-cleaner";
export * from "./classification";
export * from "./embedding-types";
export * from "./vector-math";
export * from "./embedding-registry";
export * from "./transferable-skills";
export * from "./semantic-crossover";

