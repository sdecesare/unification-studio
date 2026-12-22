"use strict";

// The fixed page elements that the views use. This file and main.js are the
// only ones that touch the page while loading.

const screen = document.querySelector("#screen");
const library = document.querySelector("#library");
const count = document.querySelector("#count");
const originalsToggle = document.querySelector("#toggle-originals");
const projectStatus = document.querySelector("#project-status");
const exportProjectButton = document.querySelector("#export-project");
const openProjectButton = document.querySelector("#open-project");
const newProjectDialog = document.querySelector("#new-project-dialog");
const newProjectName = document.querySelector("#new-project-name");
const newProjectError = document.querySelector("#new-project-error");
const projectDialog = document.querySelector("#project-dialog");
const projectFile = document.querySelector("#project-file");
const projectError = document.querySelector("#project-error");
