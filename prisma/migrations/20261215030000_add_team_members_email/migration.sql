-- メンバー行に、結びつけのためのメールアドレスを持つ（decisions.md 2026-12-15・06-data.md team_members）。既にある行は NULL（結びつけは先生の操作のまま）。
ALTER TABLE "team_members" ADD COLUMN "email" VARCHAR;
