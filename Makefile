SHELL := /bin/bash
BASE_PATH ?= /tecnoinventario
PORT ?= 8000
SERVICE ?= tecnoinventario
DB_SERVICE ?= tecnoinventario-db

.PHONY: install build run test lint deploy logs status

install:
	npm run setup

build:
	BASE_PATH=$(BASE_PATH) npm run build

run:
	APP_ENV=institutional PORT=$(PORT) BASE_PATH=$(BASE_PATH) SERVE_STATIC=true node server/dist/src/main.js

test:
	npm run typecheck
	npm run lint
	npm test

lint:
	npm run lint

deploy: build
	APP_ENV=institutional npm --prefix server run migrate
	sudo systemctl restart $(SERVICE)
	sudo systemctl status $(SERVICE) --no-pager

logs:
	journalctl -u $(SERVICE) -n 50 --no-pager

status:
	systemctl status $(DB_SERVICE) $(SERVICE) --no-pager || true
	tailscale serve status || true
