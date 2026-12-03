PREFIX ?= $(HOME)/.local
BIN := $(PREFIX)/bin

.PHONY: install uninstall test

install:
	npm install --omit=dev
	mkdir -p $(BIN)
	ln -sf $(CURDIR)/bin/mdview.js $(BIN)/mdview
	@echo "Installed: $(BIN)/mdview"

uninstall:
	rm -f $(BIN)/mdview

test:
	npm test
