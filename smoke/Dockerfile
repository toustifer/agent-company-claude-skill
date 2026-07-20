# syntax=docker/dockerfile:1.7
# Smoke test image for agentflow. Builds the agentflow binary from a host
# build-context (the temporal repo) and produces a small distroless runtime.

ARG GO_VERSION=1.26.4

# ----------------------------------------------------------------------------
# Stage 1: build
# ----------------------------------------------------------------------------
FROM golang:${GO_VERSION}-alpine AS builder

WORKDIR /src

# The temporal repo is provided via `docker buildx build --build-context
# temporal=<path>`. We copy only the `lightweight` sub-tree to keep the build
# context small and avoid pulling the whole 3k-file Temporal server tree.
COPY --from=temporal ./lightweight ./lightweight

# Re-enable Go module downloads against a fast mirror. The default proxy.golang.org
# is unreachable from many build hosts.
ENV GOPROXY=https://goproxy.cn,direct \
    GONOSUMCHECK=1

RUN apk add --no-cache git ca-certificates && \
    cd lightweight && \
    go build -trimpath -ldflags='-s -w' -o /out/agentflow ./cmd/agentflow

# ----------------------------------------------------------------------------
# Stage 2: runtime
# ----------------------------------------------------------------------------
FROM gcr.io/distroless/static-debian12:nonroot

COPY --from=builder /out/agentflow /usr/local/bin/agentflow

USER nonroot:nonroot
WORKDIR /data

# Default to stdio MCP mode so Claude Code can attach via `docker run -i`.
ENTRYPOINT ["/usr/local/bin/agentflow"]
CMD ["stdio"]
