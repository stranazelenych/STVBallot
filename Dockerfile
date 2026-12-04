FROM docker.io/library/golang:1.26.11-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags=-buildid= -o /stvballot .

FROM scratch
COPY --from=build /stvballot /stvballot
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["/stvballot", "-hosted", "-addr", ":8080"]
