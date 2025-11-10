const fs = require("fs-extra");
const path = require("path");
const ejs = require("ejs");
const archiver = require("archiver");

const GENERATED_DIR = path.join(__dirname, "..", "flutter_project_generated");
const FLUTTER_TEMPLATE_DIR = path.join(__dirname, "..", "flutter_template");
const TEMPLATES_DIR = path.join(__dirname, "..", "templates_flutter");

const generateFlutterProject = async (req, res) => {
    try {
        console.log("Payload recibido:", JSON.stringify(req.body, null, 2));
        const zipPath = await generateCode(req.body);
        res.download(zipPath, "flutter_project.zip");
    } catch (err) {
        console.error(err);
        res.status(500).send("Error generating flutter project");
    }
};

async function generateCode(diagramRequest) {
    await fs.remove(GENERATED_DIR);
    await fs.copy(FLUTTER_TEMPLATE_DIR, GENERATED_DIR);

    const libDir = path.join(GENERATED_DIR, "lib");

    await fs.ensureDir(path.join(libDir, "models"));
    await fs.ensureDir(path.join(libDir, "services"));
    await fs.ensureDir(path.join(libDir, "pages"));

    const manyToMany = diagramRequest.relationships
        .filter(r => r.type === "many_to_many")
        .map(r => {
            const sourceClass = diagramRequest.classes.find(c => c.id === r.sourceId);
            const targetClass = diagramRequest.classes.find(c => c.id === r.targetId);

            return {
                source: {
                    id: sourceClass.id,
                    name: sourceClass.name
                },
                target: {
                    id: targetClass.id,
                    name: targetClass.name
                }
            };
        });

    for (const umlClass of diagramRequest.classes) {

        let relations = [];

        relations = relations.concat(
            diagramRequest.relationships
                .filter(r =>
                    r.targetId === umlClass.id &&
                    ['one_to_one', 'one_to_many'].includes(r.type)
                )
                .map(r => {
                    const sourceClass = diagramRequest.classes.find(c => c.id === r.sourceId);
                    return sourceClass
                        ? { id: sourceClass.id, name: sourceClass.name }
                        : null;
                })
                .filter(r => r !== null)
        );

        relations = relations.concat(
            diagramRequest.relationships
                .filter(r =>
                    r.sourceId === umlClass.id &&
                    ['inheritance', 'aggregation', 'composition'].includes(r.type)
                )
                .map(r => {
                    const targetClass = diagramRequest.classes.find(c => c.id === r.targetId);
                    return targetClass
                        ? { id: targetClass.id, name: targetClass.name }
                        : null;
                })
                .filter(r => r !== null)
        );

        const ctx = {
            className: umlClass.name,
            fields: umlClass.attributes,
            relations: relations
        };

        await renderTemplate("model.dart.ejs", ctx, path.join(libDir, "models", `${umlClass.name.toLowerCase()}.dart`));

        await renderTemplate("service.dart.ejs", ctx, path.join(libDir, "services", `${umlClass.name.toLowerCase()}_service.dart`));

        await renderTemplate("form_page.dart.ejs", ctx, path.join(libDir, "pages", `${umlClass.name.toLowerCase()}_form_page.dart`));

        await renderTemplate("list_page.dart.ejs", ctx, path.join(libDir, "pages", `${umlClass.name.toLowerCase()}_list_page.dart`));
    }

    for (const rel of manyToMany) {
        const ctx = {
            source: rel.source,
            target: rel.target,
            pivot: {
                name: `${rel.source.name}${rel.target.name}`,
                source: rel.source,
                target: rel.target
            }
        };

        await renderTemplate(
            "many_to_many_page.dart.ejs",
            ctx,
            path.join(
                libDir,
                "pages",
                `${rel.source.name.toLowerCase()}_${rel.target.name.toLowerCase()}_page.dart`
            )
        );

        await renderTemplate(
            "service.dart.ejs",
            {
                className: ctx.pivot.name,
                fields: [
                    { name: `${rel.source.name.toLowerCase()}Id`, type: "int" },
                    { name: `${rel.target.name.toLowerCase()}Id`, type: "int" }
                ],
                relations: [
                    { id: rel.source.id, name: rel.source.name },
                    { id: rel.target.id, name: rel.target.name }
                ]
            },
            path.join(
                libDir,
                "services",
                `${ctx.pivot.name.toLowerCase()}_service.dart`
            )
        );

        await renderTemplate(
        "model.dart.ejs",
        {
            className: ctx.pivot.name,
            fields: [
                { name: "id", type: "String" }
            ],
            relations: [
                { id: rel.source.id, name: rel.source.name },
                { id: rel.target.id, name: rel.target.name }
            ]
        },
        path.join(
            libDir,
            "models",
            `${ctx.pivot.name.toLowerCase()}.dart`
        )
    );
    }


    await renderTemplate("home_page.dart.ejs", {
        classes: diagramRequest.classes,
        manyToMany
    }, path.join(libDir, "home_page.dart"));

    await renderTemplate("main.dart.ejs", { appTitle: "App Generada" }, path.join(libDir, "main.dart"));

    await ensureDependencies();

    const zipPath = path.join(__dirname, "..", "flutter_project_generated.zip");
    await createZip(GENERATED_DIR, zipPath);
    return zipPath;
}

async function renderTemplate(templateName, ctx, outputPath) {
    const templatePath = path.join(__dirname, "..", "templates", templateName);
    const content = await ejs.renderFile(templatePath, ctx);
    await fs.ensureDir(path.dirname(outputPath));
    await fs.writeFile(outputPath, content);
}

async function ensureDependencies() {
    const pubspecPath = path.join(GENERATED_DIR, "pubspec.yaml");
    let content = await fs.readFile(pubspecPath, "utf8");
    if (!content.includes("http:")) {
        content = content.replace(/dependencies:\s*\n/, "$&  http: ^1.2.0\n");
        await fs.writeFile(pubspecPath, content);
    }
}

async function createZip(sourceDir, zipPath) {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(zipPath);
        const archive = archiver("zip", { zlib: { level: 9 } });

        output.on("close", () => resolve(zipPath));
        archive.on("error", reject);

        archive.pipe(output);
        archive.directory(sourceDir, false);
        archive.finalize();
    });
}

module.exports = { generateFlutterProject };
