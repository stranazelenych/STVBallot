FROM docker.io/library/golang:1.26-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /stvballot .

FROM scratch
COPY --from=build /stvballot /stvballot
USER 65534
EXPOSE 42424
ENTRYPOINT ["/stvballot", "-hosted", "-addr", ":42424"]
