import './tenant-setup';
import {Schema,model,Types,type HydratedDocument,type Model} from 'mongoose';
import {QUOTATION_CURRENCY,type QuotationCurrency} from '../constants';

export type ProductStatus='active'|'archived';

export interface ProductCarton {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  pcsPerCarton: number;
  grossKg: number;
  netKg: number;
}

/** A named, reusable specification value. Keep values atomic so a quote can cite them. */
export interface ProductSpec{
  code:string;
  name:string;
  value:string;
  unit?:string;
  notes?:string;
}

/** Quantity-based price tier. The tier is a catalog reference, not a quotation. */
export interface ProductPriceTier{
  minQuantity:number;
  maxQuantity?:number;
  unitPrice:number;
  currency:QuotationCurrency;
  moq?:string;
  leadTime?:string;
  notes?:string;
}

export interface IProduct{
  projectId:Types.ObjectId;
  sku:string;
  name:string;
  category?:string;
  description?:string;
  status:ProductStatus;
  specs:ProductSpec[];
  priceTiers:ProductPriceTier[];
  moq?:string;
  leadTime?:string;
  /** Optional product thumbnail (compressed data URL or https URL). */
  imageUrl?:string;
  /** Internal reference unit cost for margin estimation; never exported externally. */
  unitCost?:number | null;
  unitCostCurrency?:QuotationCurrency | null;
  /** Target gross margin percentage (e.g. 20 means 20%). */
  targetMarginPct?:number;
  hsCode?: string | null;
  taxRebateRate?: number | null;
  carton?: ProductCarton | null;
  /** Manually set sales floor. The amount and currency are set or cleared together. */
  floorPrice?:number|null;
  floorPriceCurrency?:QuotationCurrency|null;
  notes?:string;
  source?:string;
  effectiveFrom?:Date;
  effectiveUntil?:Date;
  createdBy?:Types.ObjectId;
  createdAt:Date;
  updatedAt:Date;
}

export type ProductDocument=HydratedDocument<IProduct>;
export type ProductModel=Model<IProduct>;

const specSchema=new Schema<ProductSpec>({
  code:{type:String,required:true,trim:true,maxlength:60},
  name:{type:String,required:true,trim:true,maxlength:120},
  value:{type:String,required:true,trim:true,maxlength:500},
  unit:{type:String,trim:true,maxlength:40},
  notes:{type:String,trim:true,maxlength:1000},
},{_id:false});

const tierSchema=new Schema<ProductPriceTier>({
  minQuantity:{type:Number,required:true,min:1},
  maxQuantity:{type:Number,min:1},
  unitPrice:{type:Number,required:true,min:0.000001},
  currency:{type:String,required:true,enum:QUOTATION_CURRENCY,uppercase:true},
  moq:{type:String,trim:true,maxlength:120},
  leadTime:{type:String,trim:true,maxlength:120},
  notes:{type:String,trim:true,maxlength:1000},
},{_id:false});

const cartonSchema = new Schema<ProductCarton>({
  lengthCm: { type: Number, required: true, min: 0.01, max: 2_000 },
  widthCm: { type: Number, required: true, min: 0.01, max: 2_000 },
  heightCm: { type: Number, required: true, min: 0.01, max: 2_000 },
  pcsPerCarton: { type: Number, required: true, min: 1, max: 1_000_000, validate: Number.isInteger },
  grossKg: { type: Number, required: true, min: 0.001, max: 10_000 },
  netKg: { type: Number, required: true, min: 0.001, max: 10_000 },
}, { _id: false, skipTenant: true } as never);

const ProductSchema=new Schema<IProduct>({
  projectId:{type:Schema.Types.ObjectId,required:true,index:true},
  sku:{type:String,required:true,trim:true,uppercase:true,maxlength:80},
  name:{type:String,required:true,trim:true,maxlength:200},
  category:{type:String,trim:true,maxlength:120},
  description:{type:String,trim:true,maxlength:4000},
  status:{type:String,enum:['active','archived'],default:'active',index:true},
  specs:{type:[specSchema],default:[]},
  priceTiers:{type:[tierSchema],default:[]},
  moq:{type:String,trim:true,maxlength:120},
  leadTime:{type:String,trim:true,maxlength:120},
  imageUrl:{type:String,trim:true,maxlength:600000},
  unitCost:{type:Number,min:0},
  unitCostCurrency:{type:String,enum:[...QUOTATION_CURRENCY,null]},
  targetMarginPct:{type:Number,min:0,max:99},
  hsCode: { type: String, trim: true, match: /^\d{6,10}$/ },
  taxRebateRate: { type: Number, min: 0, max: 100 },
  carton: { type: cartonSchema },
  floorPrice:{type:Number,min:0.000001},
  floorPriceCurrency:{type:String,enum:[...QUOTATION_CURRENCY,null]},
  notes:{type:String,trim:true,maxlength:4000},
  source:{type:String,trim:true,maxlength:500},
  effectiveFrom:Date,
  effectiveUntil:Date,
  createdBy:{type:Schema.Types.ObjectId,ref:'User'},
},{timestamps:true,versionKey:false});

ProductSchema.pre('validate',function(next){
  const specs=this.specs??[];
  if(new Set(specs.map(s=>s.code.toUpperCase())).size!==specs.length)this.invalidate('specs','规格编码不能重复');
  const tiers=this.priceTiers??[];
  tiers.forEach((tier,index)=>{
    if(tier.maxQuantity!==undefined&&tier.maxQuantity<tier.minQuantity)this.invalidate(`priceTiers.${index}.maxQuantity`,'价格区间上限不能小于下限');
  });
  for(let i=1;i<tiers.length;i+=1){
    const previous=tiers[i-1];
    if(previous.maxQuantity===undefined||tiers[i].minQuantity<=previous.maxQuantity)this.invalidate('priceTiers','价格区间必须按数量升序且互不重叠');
  }
  if(this.effectiveUntil&&this.effectiveFrom&&this.effectiveUntil<=this.effectiveFrom)this.invalidate('effectiveUntil','失效时间必须晚于生效时间');
  if (this.carton && this.carton.grossKg < this.carton.netKg) this.invalidate('carton.grossKg', '箱毛重不能小于箱净重');
  next();
});

ProductSchema.index({projectId:1,sku:1},{unique:true});
ProductSchema.index({projectId:1,status:1,updatedAt:-1});
ProductSchema.index({projectId:1,category:1,name:1});
ProductSchema.index({ organizationId: 1, projectId: 1, name: 1 }, { name: 'product_project_approval_name' });

export const Product=model<IProduct,ProductModel>('Product',ProductSchema);
export default Product;
