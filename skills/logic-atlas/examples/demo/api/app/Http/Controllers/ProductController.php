<?php

namespace App\Http\Controllers;

use App\Models\Product;

class ProductController extends Controller
{
    public function index()
    {
        $products = Product::where('active', true)->get();

        foreach ($products as $product) {
            $product->category_name = $product->category->name;
        }

        return response()->json($products);
    }
}
