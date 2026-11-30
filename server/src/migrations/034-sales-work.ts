import { SalesWorkTask } from '../models/SalesWorkTask';
import type { Migration } from './types';
export const salesWorkMigration: Migration = {
  id:'20261130-034-sales-work',version:1,name:'Add private daily sales work records and source identity indexes',
  async up(connection){
    const tasks=connection.model(SalesWorkTask.modelName);
    await tasks.updateMany({originDay:{$exists:false}},[{$set:{originDay:{$ifNull:[{$arrayElemAt:['$history.day',0]},'$plannedDay']}}}]);
    await tasks.createIndexes();
  },
};
