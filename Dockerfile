FROM golang:1.25.13-alpine AS builder

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/sharebox ./cmd/sharebox

FROM alpine:3.22

RUN addgroup -g 1000 -S sharebox && adduser -u 1000 -S -G sharebox sharebox

WORKDIR /app

COPY --from=builder /out/sharebox /usr/local/bin/sharebox

ENV SHAREBOX_PORT=8080
ENV SHAREBOX_DATA_DIR=/app/data

RUN mkdir -p /app/data && chown -R sharebox:sharebox /app

USER sharebox

EXPOSE 8080

CMD ["sharebox"]
