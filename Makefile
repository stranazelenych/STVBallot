test:
	$(MAKE) -C test
.PHONY: test

dist:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o dist/stvballot-linux .
	CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -ldflags=-H=windowsgui -o dist/stvballot.exe .
	CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -o dist/stvballot-macos .
.PHONY: dist
