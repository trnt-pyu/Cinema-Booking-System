// Explicit allowlist. Never discover or execute arbitrary seed/QA files.
const files=Object.freeze(['00_demo_catalog.cjs','01_movie_catalog.cjs','02_b12_demo_dataset.cjs']);
exports.catalogSeedFiles=files;
exports.seedCatalog=async function seedCatalog(db){
  if(typeof db?.transaction!=='function')throw new Error('Catalog seed requires database transaction');
  await db.transaction(async trx=>{
    await require('./b12-dataset.cjs').lockCatalogMaintenance(trx);
    for(const name of files)await require('./seeds/'+name).seed(trx);
  });
};
