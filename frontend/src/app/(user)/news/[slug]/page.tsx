import Image from "next/image";
import { BlogContent } from "@/components/custom/BlogContent";
import Link from "next/link";
import NotFoundPage from "@/components/common/Not-Found";
import QueryForm from "@/components/custom/QueryForm";
import BlogViewTracker from "@/components/custom/BlogViewTracker";
import BlogLikes from "@/components/custom/BlogLikes";
import { BlogComments } from "@/components/custom/BuildCommentTree";
import SocialShare from "@/components/custom/SocialSharing";
import LatestNewsSidebar from "@/components/custom/LatestNewsSidebar";
import TrandingNewsSidebar from "@/components/custom/TrandingNewsSidebar";
import Script from "next/script";
import Breadcrumb from "@/components/common/Breadcrumb";
import { readingTime } from "@/utils/readingTime";
import { Clock, User, Share2 } from "lucide-react";
import { notFound } from "next/navigation";
import { getBreadcrumbSchema } from "@/lib/schema/breadcrumb.schema";
import { getNewsSchema } from "@/lib/schema/news.schema";
import HelpfulResources from "@/components/custom/HelpfulResources";
import { CommentDailog } from "@/components/custom/CommentDailog";
import { TableOfContents } from "@/components/custom/TableOfContents";
import { extractHeadings, addIdsToHeadings } from "@/utils/blogUtils";
// Fetch blog by slug
async function getNews(slug: string, token?: string) {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/news/${slug}?token=${token}`,
    {
      cache: "no-cache",
    },
  );

  if (!res.ok) return notFound();
  const data = await res.json();
  return data?.data;
}

// SEO Metadata
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { slug } = await params;
  const { token } = await searchParams;
  const { news } = await getNews(slug, token);

  if (!news) {
    return {
      title: "News Not Found | Musafir Baba",
      description: "The requested news could not be found.",
    };
  }

  const title = news.metaTitle || news.title;
  const description =
    news.metaDescription ||
    news.excerpt ||
    news.content?.slice(0, 160) ||
    "Read this travel blog on Musafir Baba.";
  const image =
    news.coverImage?.url || "https://musafirbaba.com/default-og.jpg";
  const url = news?.canonicalUrl
    ? `https://musafirbaba.com${news.canonicalUrl}`
    : `https://musafirbaba.com/news/${news.slug}`;

  return {
    title,
    description,
    alternates: {
      canonical: url,
    },
    keywords: news.keywords?.length
      ? news.keywords.join(", ")
      : news.tags?.join(", "),
    openGraph: {
      title,
      description,
      url,
      siteName: "Musafir Baba",
      type: "article",
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

// Blog Detail Page
export default async function NewsDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { slug } = await params;
  const { token } = await searchParams;
  const { news, comments } = await getNews(slug, token);
  if (!news) return notFound();
  const readTime = readingTime(news.content || "");

  const breadcrumbSchema = getBreadcrumbSchema("news/" + slug);
  const newsSchema = getNewsSchema(
    news.title,
    news.description,
    news.slug,
    news.coverImage?.url || "",
    news.createdAt,
    news.updatedAt || news.createdAt,
    news.author?.name || "Musafir Baba",
  );

  const headings = extractHeadings(news.content || "");
  const contentWithIds = addIdsToHeadings(news.content || "");
  const schema = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: news.title,
    description: news.metaDescription || news.excerpt,
    image: news.coverImage?.url || "https://musafirbaba.com/logo.svg",
    datePublished: news.createdAt,
    dateModified: news.updatedAt || news.createdAt,
    author: {
      "@type": "Person",
      name: news.author?.name || "Musafir Baba",
    },
    publisher: {
      "@type": "Organization",
      name: "Musafir Baba",
      logo: {
        "@type": "ImageObject",
        url: "https://musafirbaba.com/logo.svg",
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `https://musafirbaba.com/news/${news.slug}`,
    },
  };

  return (
    <div>
      <div className="flex flex-col mx-auto max-w-7xl px-12 mt-5">
        <Breadcrumb title={news.title} />
      </div>
      <div className="flex flex-col lg:flex-row gap-8 mx-auto max-w-7xl py-4 px-12">
        <article className="lg:w-6/9 space-y-5 ">
          {/* Cover Image */}

          <div className="relative w-full h-80 md:h-96 rounded-2xl overflow-hidden shadow-lg">
            <Image
              src={news.coverImage.url}
              alt={news.title}
              fill
              className="object-cover"
              priority
            />
          </div>

          {/* Title & Meta */}
          <header className="mt-6 space-y-2">
            <h1 className="text-3xl md:text-4xl font-bold ">{news.title}</h1>
            <div className="flex flex-wrap gap-4 text-sm text-gray-600 items-center">
              <span className="flex items-center gap-2 ">
                <User size={16} />
                {/* Linked only when the author exists (no /author/undefined) */}
                {news.author?.slug ? (
                  <Link href={`/author/${news.author.slug}`}>
                    {news.author?.name}
                  </Link>
                ) : (
                  <span>{news.author?.name}</span>
                )}
              </span>
              <span>
                📅{" "}
                {new Date(news.createdAt).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </span>
              <span>
                <BlogViewTracker id={news._id} view={news?.views} type="news" />
              </span>
              {/* <span>
                <BlogLikes id={news._id} initialLikes={news.likes} />
              </span> */}
              <span className="flex items-center gap-2 ">
                <Clock size={16} />
                {readTime} Min Read
              </span>
            </div>
            {/* Tags */}
            <div className="flex flex-wrap gap-2 mt-2">
              {news.tags.map((tag: string) => (
                <span
                  key={tag}
                  className="bg-gray-100 text-gray-700 text-xs px-2 py-1 rounded-full"
                >
                  #{tag}
                </span>
              ))}
            </div>
          </header>
          <div className="border border-gray-400 px-4 py-8 flex gap-6 w-full rounded-md bg-gray-50">
            <p className="bg-[#FE5300] w-1 rounded-lg"></p>
            <p className="italic text-gray-500">{news.excerpt}</p>
          </div>

          {/* Table of Contents */}
          <TableOfContents headings={headings} />

          {/* Blog Content */}
          <section className="detail-content-headings prose prose-lg max-w-none mt-6">
            <BlogContent html={contentWithIds} />
          </section>

          {news.footerLinks && news.footerLinks.length > 0 && (
            <div className="mt-8 md:mt-10">
              <HelpfulResources data={news.footerLinks ?? []} />
            </div>
          )}
          <div className="flex gap-3 mt-5">
            <p className="font-semibold ">
              Last Updated:{" "}
              <span className="text-gray-600">
                {new Date(news.updatedAt).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </span>
            </p>
            <span className="relative group inline-block">
              {/* Social buttons (hidden until hover) */}
              <div className="absolute hidden group-hover:flex">
                <SocialShare
                  url={`https://musafirbaba.com/news/${news.slug}`}
                  title={news.title}
                />
              </div>

              {/* Share icon */}
              <Share2 className="cursor-pointer" />
            </span>
          </div>

          {/* Comments Section */}
          <section className="mt-10 w-full">
            <CommentDailog
              blogId={news._id}
              initialComments={comments}
              type="blog"
            />
          </section>
        </article>
        <div className="lg:w-3/9 space-y-10">
          {/* <QueryForm /> */}
          <LatestNewsSidebar currentId={news?._id} />
          <TrandingNewsSidebar currentId={news?._id} />
        </div>
        {/* ✅ JSON-LD Schema */}
        {/* {news.schemaType?.includes("News") && ( */}
        <Script
          id="news-schema"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(newsSchema) }}
        />
        {/* )} */}

        <Script
          id="breadcrumb-schema"
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(breadcrumbSchema),
          }}
        />
      </div>
    </div>
  );
}
