---
status: accepted
---

# Combine Measured Structural Metrics with Explicitly Labeled Conceptual Charts

The Overview page's single horizontal three-chart performance row will pair measured repository metrics (Progressive Disclosure Index weight of ~1,200 tokens vs. full-load skill instructions) with clearly labeled conceptual models (the Smart Zone vs. Dumb Zone ~40% context-degradation curve comparing a monolithic single-chat agent against subagent splitting, and Single Agent vs. AEGIS gated pipeline rework).

## Considered Options

- **Measured structural metrics only**: Zero credibility risk, but cannot visually explain context-window degradation or multi-stage defect capture.
- **Unlabeled synthetic performance percentages**: High visual punch, but misleads developers because the repository has no controlled A/B benchmark dataset.
- **Defer charts until full A/B benchmarks exist**: Blocks launch of the showcase site on benchmark infrastructure.

## Consequences

- Every chart carries an explicit Evidence Label (`Measured Repo Metric` or `Conceptual Model`) so readers know what is empirical vs. illustrative.
- Future empirical benchmarks can replace or augment conceptual charts without redesigning the three-chart horizontal row layout.
