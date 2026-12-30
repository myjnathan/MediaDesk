# Spec Delta: studio-director

## Purpose

作者在本地工作室预览和剪辑当前视频，保留当前项目的对话上下文与原片，支持按帧选段、另存、重启复用和独立创建视频稿。

## ADDED Requirements

### Requirement: 前台选段

Alca SHALL 在视频预览中将对话和素材读取绑定到同一视频。

#### Scenario: 另存和重开

- **WHEN** 作者选择第 24 帧到第 110 帧之前并发送
- **THEN** 另存 86 帧，原片不动，重启后可直接打开。

#### Scenario: 目标失效

- **WHEN** 片号、会话或范围改变，或作者已关闭预览
- **THEN** 拒绝过期修改或迟到的预览，并保留原稿。

#### Scenario: 只查看

- **WHEN** 作者说打开片段且不要重新生成
- **THEN** 只复用已有视频，不触发渲染。
