import mongoose, { Schema } from "mongoose";

const trailerBrandSchema = new Schema({
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
}, { timestamps: true })

//auto generate slug
trailerBrandSchema.pre("validate", function () {
    if (this.name) {
        this.name = this.name.trim();
        this.slug = this.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
})

export const TrailerBrand = mongoose.model("TrailerBrand", trailerBrandSchema);